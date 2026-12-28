import {
  can,
  type CurrentUser,
  findTransition,
  MAX_COMMENTS,
  MAX_REQUESTER_COMMENTS,
  type TICKET_EVENT_TYPES,
  type TicketKind,
  type TicketPriority,
  type TicketStatus,
  type IdentityMethod,
  type requestFields,
  type TicketChannel,
  type transitionRequest,
  type createInternalRequest,
  type createTicketRequest,
  type updateTicketRequest,
  type workLogRequest,
} from '@itoc/shared';
import { and, count, eq, inArray, isNotNull, isNull, lte, or, type SQL, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  assets,
  attachments,
  categories,
  employees,
  requesterSessionTickets,
  slaTargets,
  ticketAssets,
  ticketComments,
  ticketCounters,
  ticketEvents,
  ticketReads,
  tickets,
  users,
  workLogs,
} from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { hashAccessCode, newAccessCode } from '../../lib/access-code.ts';
import { AppError } from '../../lib/errors.ts';
import { notify } from '../notifications/service.ts';
import { isOpenTicket, visibleTickets } from './filter.ts';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Ticket = typeof tickets.$inferSelect;
type User = Pick<CurrentUser, 'id' | 'role'>;
/** 'REQUESTER'는 로그인하지 않은 요청자다. 부르는 쪽이 요청에 접근할 수 있는지 먼저 확인해야 한다. */
export type Actor = User | 'REQUESTER';

const staffId = (actor: Actor | 'SYSTEM') => (typeof actor === 'string' ? null : actor.id);

export async function addEvent(
  tx: Tx,
  ticketId: number,
  actor: Actor | 'SYSTEM',
  type: (typeof TICKET_EVENT_TYPES)[number],
  values: { fromValue?: string | null; toValue?: string | null; reason?: string | null } = {},
) {
  await tx.insert(ticketEvents).values({
    ticketId,
    actorId: staffId(actor),
    byRequester: actor === 'REQUESTER',
    type,
    ...values,
    // DB 기본값은 트랜잭션을 시작한 시각이라, 잠금을 기다린 변경이 먼저 끝난 변경보다 앞선 것으로 남는다.
    createdAt: new Date(),
  });
}

/** 범위 밖이면 존재 여부를 숨기려고 404. 변경 전에는 행을 잠근다. */
export async function lockTicket(tx: Tx, actor: Actor, ticketId: number): Promise<Ticket> {
  const [ticket] = await tx
    .select()
    .from(tickets)
    .where(
      and(
        eq(tickets.id, ticketId),
        actor === 'REQUESTER' ? eq(tickets.kind, 'REQUEST') : visibleTickets(actor),
      ),
    )
    .for('update');
  if (!ticket) throw new AppError('NOT_FOUND');
  return ticket;
}

/**
 * 직원 브라우저의 접근 권한을 요청을 잠근 뒤에 다시 본다. 잠금을 기다리는 사이에
 * 확인코드가 재발급되면 이 브라우저는 끊긴 것이다. 볼 수 없으면 NOT_FOUND를 던진다.
 */
export type Recheck = (tx: Tx) => Promise<unknown>;

export function assertEditable(ticket: Ticket) {
  if (ticket.status === 'CLOSED' || ticket.status === 'CANCELED')
    throw new AppError('TICKET_CLOSED');
}

async function lockVersion(tx: Tx, actor: Actor, ticketId: number, version: number) {
  const ticket = await lockTicket(tx, actor, ticketId);
  if (ticket.version !== version) throw new AppError('VERSION_CONFLICT');
  return ticket;
}

const update = (tx: Tx, ticket: Ticket, values: Partial<typeof tickets.$inferInsert>) =>
  tx
    .update(tickets)
    .set({ ...values, version: sql`${tickets.version} + 1` })
    .where(eq(tickets.id, ticket.id));

const NO_IDENTITY = { identityMethod: null, identityVerifiedBy: null, identityVerifiedAt: null };

/** 퇴사 처리한 직원의 열린 요청은 본인 확인을 다시 받는다. */
export const clearIdentity = (tx: Tx, employeeId: number) =>
  tx
    .update(tickets)
    .set({ ...NO_IDENTITY, version: sql`${tickets.version} + 1` })
    .where(
      and(
        eq(tickets.requesterId, employeeId),
        isNotNull(tickets.identityVerifiedAt),
        isOpenTicket(),
      ),
    );

/**
 * IT팀 사람이 더 볼 수 없게 된 요청 가운데, 지금 확인코드를 그 사람이 받은 것을 무효로 한다.
 * 코드를 받은 사람은 마지막으로 재발급한 사람이고, 재발급한 적이 없으면 대신 등록한 사람이다.
 * 역할·사용 여부·담당자를 바꾼 뒤에 부른다.
 */
export async function revokeAccessCodes(tx: Tx, actor: User, holderId: number, ticketId?: number) {
  const [holder] = await tx
    .select({ id: users.id, role: users.role, isActive: users.isActive })
    .from(users)
    .where(eq(users.id, holderId));
  if (!holder) return;
  const visible = holder.isActive ? (visibleTickets(holder) ?? sql`true`) : sql`false`;
  const revoked = await tx
    .update(tickets)
    .set({ accessCodeHash: null, version: sql`${tickets.version} + 1` })
    .where(
      and(
        ticketId === undefined ? undefined : eq(tickets.id, ticketId),
        isNotNull(tickets.accessCodeHash),
        sql`(${visible}) IS NOT TRUE`,
        sql`coalesce((SELECT e.actor_id FROM ${ticketEvents} e WHERE e.ticket_id = ${tickets.id}
          AND e.type = 'ACCESS_CODE' ORDER BY e.id DESC LIMIT 1), ${tickets.createdBy}) = ${holderId}`,
      ),
    )
    .returning({ id: tickets.id });
  if (revoked.length === 0) return;
  const ids = revoked.map((t) => t.id);
  await tx.delete(requesterSessionTickets).where(inArray(requesterSessionTickets.ticketId, ids));
  for (const id of ids) await addEvent(tx, id, actor, 'ACCESS_CODE', { toValue: 'REVOKED' });
}

async function nextTicketNo(tx: Tx, kind: TicketKind) {
  const year = Number(
    new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Seoul' }).format(),
  );
  // 카운터 행이 잠기므로 동시에 등록해도 번호가 겹치거나 건너뛰지 않는다.
  const [row] = await tx
    .insert(ticketCounters)
    .values({ year, kind, lastNo: 1 })
    .onConflictDoUpdate({
      target: [ticketCounters.year, ticketCounters.kind],
      set: { lastNo: sql`${ticketCounters.lastNo} + 1` },
    })
    .returning();
  const prefix = kind === 'REQUEST' ? 'REQ' : 'TSK';
  return `${prefix}-${year}-${String(row?.lastNo).padStart(5, '0')}`;
}

async function dueAt(tx: Tx, priority: TicketPriority, from: Date) {
  const [target] = await tx.select().from(slaTargets).where(eq(slaTargets.priority, priority));
  if (!target) throw new Error(`목표시간이 없습니다: ${priority}`);
  return new Date(from.getTime() + target.targetMinutes * 60_000);
}

async function findCategory(tx: Tx, categoryId: number, kind: TicketKind) {
  const [category] = await tx
    .select()
    .from(categories)
    .where(
      and(eq(categories.id, categoryId), eq(categories.kind, kind), eq(categories.isActive, true)),
    );
  if (!category) throw new AppError('INVALID_REFERENCE');
  return category;
}

async function assertAssignable(tx: Tx, userId: number) {
  const [user] = await tx
    .select({ role: users.role })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.isActive, true)));
  if (!user || !can(user.role, 'ticket.work')) throw new AppError('INVALID_ASSIGNEE');
}

/** 직원이 고를 수 있는 장비: 본인에게 지급된 것과 같은 위치의 공용 프린터 */
export const employeeAssets = (employeeId: number) =>
  sql`(${assets.currentEmployeeId} = ${employeeId} OR (${assets.type} = 'PRINTER' AND ${assets.status} = 'IN_USE'
    AND ${assets.locationId} = (SELECT location_id FROM employees WHERE id = ${employeeId})))`;

async function linkAssets(
  tx: Tx,
  ticketId: number,
  assetIds: number[],
  linkedBy: number | null,
  scope?: SQL,
) {
  const ids = [...new Set(assetIds)];
  if (ids.length === 0) return;
  const found = await tx
    .select({ id: assets.id })
    .from(assets)
    .where(and(inArray(assets.id, ids), scope));
  if (found.length !== ids.length) throw new AppError('INVALID_REFERENCE');
  await tx.insert(ticketAssets).values(ids.map((assetId) => ({ ticketId, assetId, linkedBy })));
}

const one = <T>(rows: T[]): T => {
  const [row] = rows;
  if (!row) throw new Error('INSERT가 행을 돌려주지 않았습니다.');
  return row;
};

export interface NewRequest extends z.output<typeof requestFields> {
  /** 직원 대장의 직원. 이름을 적었으면 이름·부서는 적은 값을 쓰고, 직원을 찾았을 때만 연결한다. */
  requester:
    | { employeeId: number }
    | { name: string; departmentId?: number; departmentName?: string; employeeId?: number };
  channel: TicketChannel;
  clientIp?: string;
  submissionId?: string;
  accessCode: string;
  /** 접속 IP로 추정한 장비. 대장에 없는 직원도 고를 수 있다. */
  deviceId?: number;
  /** 이 직원의 장비를 고를 수 있다. 사번으로 찾아 장비를 보여 준 직원이며 요청자와 다를 수 있다. */
  devicesOf?: number;
}

export async function insertRequest(tx: Tx, actor: Actor, input: NewRequest) {
  const { assetIds, requester, accessCode, deviceId, devicesOf, ...values } = input;
  const employee = requester.employeeId ? await findEmployee(tx, requester.employeeId) : null;
  const { defaultPriority } = await findCategory(tx, values.categoryId, 'REQUEST');
  const createdAt = new Date();
  const ticket = one(
    await tx
      .insert(tickets)
      .values({
        ...values,
        kind: 'REQUEST',
        ticketNo: await nextTicketNo(tx, 'REQUEST'),
        priority: defaultPriority,
        requesterId: employee?.id,
        requesterName: 'name' in requester ? requester.name : employee?.name,
        requesterDepartmentId:
          'name' in requester ? requester.departmentId : employee?.departmentId,
        requesterDepartmentName: 'name' in requester ? requester.departmentName : undefined,
        createdBy: staffId(actor),
        accessCodeHash: hashAccessCode(accessCode),
        createdAt,
        dueAt: await dueAt(tx, defaultPriority, createdAt),
      })
      .returning(),
  );
  await addEvent(tx, ticket.id, actor, 'CREATED', { toValue: 'NEW' });
  const owner = devicesOf ?? employee?.id;
  const allowed = or(
    owner ? employeeAssets(owner) : undefined,
    deviceId ? eq(assets.id, deviceId) : undefined,
  );
  await linkAssets(tx, ticket.id, assetIds, staffId(actor), allowed ?? sql`false`);
  return ticket;
}

/** IT팀이 전화·구두 요청을 대신 등록한다. 확인코드는 담당자가 직원에게 알려준다. */
export function createRequest(db: Db, user: User, body: z.output<typeof createTicketRequest>) {
  const { employeeId, requesterName = '', departmentId, ...values } = body;
  const accessCode = newAccessCode();
  const requester = employeeId ? { employeeId } : { name: requesterName, departmentId };
  return db.transaction(async (tx) => {
    const ticket = await insertRequest(tx, user, { ...values, requester, accessCode });
    return { ...ticket, accessCode };
  });
}

const activeEmployee = (tx: Tx, employeeId: number) =>
  tx
    .select()
    .from(employees)
    .where(and(eq(employees.id, employeeId), eq(employees.isActive, true)));

async function findEmployee(tx: Tx, employeeId: number) {
  const [employee] = await activeEmployee(tx, employeeId);
  if (!employee) throw new AppError('INVALID_REFERENCE');
  return employee;
}

/** 대장에 없는 이름으로 접수된 요청을 담당자가 확인한 직원과 연결한다. */
export function linkRequester(
  db: Db,
  user: User,
  ticketId: number,
  body: { employeeId: number; version: number },
) {
  return db.transaction(async (tx) => {
    const ticket = await lockVersion(tx, user, ticketId, body.version);
    assertEditable(ticket);
    if (ticket.kind !== 'REQUEST') throw new AppError('TRANSITION_NOT_ALLOWED');
    const employee = await findEmployee(tx, body.employeeId);
    if (ticket.requesterId === employee.id) return;
    await update(tx, ticket, {
      requesterId: employee.id,
      requesterName: employee.name,
      requesterDepartmentId: employee.departmentId,
      // 확인한 사람이 달라졌으므로 본인 확인도 다시 해야 한다.
      ...NO_IDENTITY,
    });
    await addEvent(tx, ticket.id, user, 'REQUESTER', {
      fromValue: ticket.requesterName,
      toValue: employee.name,
    });
  });
}

/** 계정 초기화·권한 변경 전에 담당자가 본인을 확인했다는 기록. 감사 로그에도 남긴다. */
export function verifyIdentity(
  db: Db,
  req: FastifyRequest,
  user: User,
  ticketId: number,
  body: { method: IdentityMethod; version: number },
) {
  return db.transaction(async (tx) => {
    const ticket = await lockVersion(tx, user, ticketId, body.version);
    assertEditable(ticket);
    if (ticket.kind !== 'REQUEST') throw new AppError('TRANSITION_NOT_ALLOWED');
    // 누구인지 정해지지 않았거나 대장에 번호가 없으면, 요청에 적힌 정보로만 확인하게 된다.
    // 확인하는 사이에 퇴사 처리되면 둘 중 하나가 기다리도록 직원 행을 함께 잠근다.
    const [employee] = ticket.requesterId
      ? await activeEmployee(tx, ticket.requesterId).for('share')
      : [];
    if (!employee || (body.method === 'CALLBACK' && !employee.phone))
      throw new AppError('IDENTITY_NEEDS_EMPLOYEE');
    await update(tx, ticket, {
      identityMethod: body.method,
      identityVerifiedBy: user.id,
      identityVerifiedAt: new Date(),
    });
    await addEvent(tx, ticket.id, user, 'IDENTITY', { toValue: body.method });
    await writeAudit(tx, req, {
      action: 'IDENTITY_VERIFY',
      entityType: 'ticket',
      entityId: ticket.id,
      after: { method: body.method, requesterId: ticket.requesterId },
    });
  });
}

/** 코드를 잃어버렸을 때. 이전 코드와, 그 요청을 기억하던 브라우저의 연결을 모두 끊는다. */
export function reissueAccessCode(
  db: Db,
  req: FastifyRequest,
  user: User,
  ticketId: number,
  version: number,
) {
  return db.transaction(async (tx) => {
    // 두 명이 동시에 재발급하면 먼저 받은 코드는 바로 못 쓰게 된다. 늦은 쪽에 알려 주려고 version을 본다.
    const ticket = await lockVersion(tx, user, ticketId, version);
    if (ticket.kind !== 'REQUEST') throw new AppError('TRANSITION_NOT_ALLOWED');
    const accessCode = newAccessCode();
    await update(tx, ticket, { accessCodeHash: hashAccessCode(accessCode) });
    await tx.delete(requesterSessionTickets).where(eq(requesterSessionTickets.ticketId, ticketId));
    await addEvent(tx, ticketId, user, 'ACCESS_CODE');
    await writeAudit(tx, req, {
      action: 'ACCESS_CODE_REISSUE',
      entityType: 'ticket',
      entityId: ticketId,
    });
    return { accessCode };
  });
}

export function createInternal(db: Db, user: User, body: z.output<typeof createInternalRequest>) {
  const { assetIds, assigneeId, scheduledFor, ...values } = body;
  return db.transaction(async (tx) => {
    await findCategory(tx, values.categoryId, 'INTERNAL');
    if (assigneeId) await assertAssignable(tx, assigneeId);
    const createdAt = new Date();
    const ticket = one(
      await tx
        .insert(tickets)
        .values({
          ...values,
          kind: 'INTERNAL',
          ticketNo: await nextTicketNo(tx, 'INTERNAL'),
          status: assigneeId ? 'ASSIGNED' : 'NEW',
          assigneeId,
          scheduledFor,
          createdBy: user.id,
          createdAt,
          // 예정일이 있으면 그날이 목표이고, 없으면 우선순위별 목표시간을 쓴다.
          dueAt: scheduledFor
            ? new Date(`${scheduledFor}T23:59:59+09:00`)
            : await dueAt(tx, values.priority, createdAt),
        })
        .returning(),
    );
    await addEvent(tx, ticket.id, user, 'CREATED', { toValue: 'NEW' });
    if (assigneeId) {
      await addEvent(tx, ticket.id, user, 'ASSIGNEE', { toValue: String(assigneeId) });
      await addEvent(tx, ticket.id, user, 'STATUS', { fromValue: 'NEW', toValue: 'ASSIGNED' });
      await notify(tx, { to: assigneeId, actorId: user.id, type: 'ASSIGNED', ticket });
    }
    await linkAssets(tx, ticket.id, assetIds, user.id);
    return ticket;
  });
}

export function assign(
  db: Db,
  user: User,
  ticketId: number,
  body: { assigneeId: number; version: number },
) {
  return db.transaction(async (tx) => {
    const ticket = await lockVersion(tx, user, ticketId, body.version);
    assertEditable(ticket);
    if (ticket.status === 'RESOLVED') throw new AppError('TRANSITION_NOT_ALLOWED');
    await assertAssignable(tx, body.assigneeId);
    if (ticket.assigneeId === body.assigneeId) return;
    const isNew = ticket.status === 'NEW';
    await update(tx, ticket, {
      assigneeId: body.assigneeId,
      ...(isNew && { status: 'ASSIGNED' }),
      firstResponseAt: ticket.firstResponseAt ?? new Date(),
    });
    await addEvent(tx, ticket.id, user, 'ASSIGNEE', {
      fromValue: ticket.assigneeId === null ? null : String(ticket.assigneeId),
      toValue: String(body.assigneeId),
    });
    if (isNew)
      await addEvent(tx, ticket.id, user, 'STATUS', { fromValue: 'NEW', toValue: 'ASSIGNED' });
    // 처음 배정할 때는 대신 등록한 사람이 코드를 쥐고 있다.
    const holderId = ticket.assigneeId ?? ticket.createdBy;
    if (holderId !== null) await revokeAccessCodes(tx, user, holderId, ticket.id);
    await notify(tx, { to: body.assigneeId, actorId: user.id, type: 'ASSIGNED', ticket });
  });
}

export function transition(
  db: Db,
  actor: Actor,
  ticketId: number,
  { to, reason, resolution, version }: z.output<typeof transitionRequest>,
  recheck?: Recheck,
) {
  return db.transaction(async (tx) => {
    const ticket = await lockVersion(tx, actor, ticketId, version);
    await recheck?.(tx);
    const role = actor === 'REQUESTER' ? 'REQUESTER' : 'STAFF';
    const allowed = findTransition(ticket.kind, ticket.status, to, role);
    if (!allowed) throw new AppError('TRANSITION_NOT_ALLOWED');
    if (allowed.requires === 'reason' && !reason) throw new AppError('REASON_REQUIRED');
    if (allowed.requires === 'resolution' && !resolution) throw new AppError('RESOLUTION_REQUIRED');

    const reopened = ticket.status === 'RESOLVED' && to === 'IN_PROGRESS';
    if (role === 'STAFF' && (to === 'RESOLVED' || (to === 'IN_PROGRESS' && !reopened))) {
      const [category] = await tx
        .select({ requiresIdentityCheck: categories.requiresIdentityCheck })
        .from(categories)
        .where(eq(categories.id, ticket.categoryId));
      if (category?.requiresIdentityCheck && !ticket.identityVerifiedAt)
        throw new AppError('IDENTITY_CHECK_REQUIRED');
    }
    const now = new Date();
    await update(tx, ticket, {
      status: to,
      ...(to === 'RESOLVED' && { resolvedAt: now, resolutionSummary: resolution }),
      ...(to === 'CLOSED' && { closedAt: now }),
      // 다시 열면서 부탁이 달라질 수 있어 본인 확인도 다시 받는다.
      ...(reopened && { resolvedAt: null, reopenCount: ticket.reopenCount + 1, ...NO_IDENTITY }),
    });
    await addEvent(tx, ticket.id, actor, reopened ? 'REOPEN' : 'STATUS', {
      fromValue: ticket.status,
      toValue: to,
      reason,
    });
    await notify(tx, {
      to: ticket.assigneeId,
      actorId: staffId(actor),
      type: reopened ? 'REOPENED' : to === 'CANCELED' ? 'CANCELED' : 'STATUS',
      ticket,
    });
  });
}

export function updateTicket(
  db: Db,
  user: User,
  ticketId: number,
  { priority, categoryId, version }: z.output<typeof updateTicketRequest>,
) {
  return db.transaction(async (tx) => {
    const ticket = await lockVersion(tx, user, ticketId, version);
    assertEditable(ticket);
    const values: Partial<typeof tickets.$inferInsert> = {};
    if (priority && priority !== ticket.priority) {
      values.priority = priority;
      // 예정일이 있는 자체 업무는 우선순위가 바뀌어도 목표가 그대로다.
      if (!ticket.scheduledFor) values.dueAt = await dueAt(tx, priority, ticket.createdAt);
      await addEvent(tx, ticket.id, user, 'PRIORITY', {
        fromValue: ticket.priority,
        toValue: priority,
      });
    }
    if (categoryId && categoryId !== ticket.categoryId) {
      const next = await findCategory(tx, categoryId, ticket.kind);
      const [previous] = await tx
        .select({ code: categories.code })
        .from(categories)
        .where(eq(categories.id, ticket.categoryId));
      values.categoryId = categoryId;
      await addEvent(tx, ticket.id, user, 'CATEGORY', {
        fromValue: previous?.code,
        toValue: next.code,
      });
    }
    if (Object.keys(values).length > 0) await update(tx, ticket, values);
  });
}

export function addComment(
  db: Db,
  actor: Actor,
  ticketId: number,
  { body, isInternal }: { body: string; isInternal: boolean },
  recheck?: Recheck,
) {
  return db.transaction(async (tx) => {
    const ticket = await lockTicket(tx, actor, ticketId);
    await recheck?.(tx);
    assertEditable(ticket);
    const [written] = await tx
      .select({ all: count(), byRequester: count(sql`${ticketComments.authorId} IS NULL OR NULL`) })
      .from(ticketComments)
      .where(eq(ticketComments.ticketId, ticketId));
    // 직원의 한도는 자기가 쓴 것만 센다. 모두 세면 볼 수 없는 내부 메모의 수가 드러난다.
    const full =
      actor === 'REQUESTER'
        ? (written?.byRequester ?? 0) >= MAX_REQUESTER_COMMENTS
        : (written?.all ?? 0) >= MAX_COMMENTS;
    if (full) throw new AppError('TOO_MANY_COMMENTS');
    await tx
      .insert(ticketComments)
      .values({ ticketId, authorId: staffId(actor), body, isInternal, createdAt: new Date() });
    if (actor !== 'REQUESTER' && !isInternal && !ticket.firstResponseAt) {
      await tx.update(tickets).set({ firstResponseAt: new Date() }).where(eq(tickets.id, ticketId));
    }
    await notify(tx, { to: ticket.assigneeId, actorId: staffId(actor), type: 'COMMENT', ticket });
  });
}

/**
 * 자기가 쓴 메시지만 지운다. 빈 말풍선이 남지 않게 행을 지우고, 감사 로그에는 내용 없이 지운 사실만 남긴다.
 * 요청자의 메시지는 author_id가 비어 있다.
 */
export function deleteComment(
  db: Db,
  req: FastifyRequest,
  actor: Actor,
  target: { ticketId?: number; commentId: number },
  recheck?: Recheck,
) {
  const own = and(
    eq(ticketComments.id, target.commentId),
    target.ticketId === undefined ? undefined : eq(ticketComments.ticketId, target.ticketId),
    actor === 'REQUESTER'
      ? and(isNull(ticketComments.authorId), eq(ticketComments.isInternal, false))
      : eq(ticketComments.authorId, actor.id),
  );
  return db.transaction(async (tx) => {
    const [found] = await tx
      .select({ ticketId: ticketComments.ticketId })
      .from(ticketComments)
      .where(own);
    if (!found) throw new AppError('NOT_FOUND');
    const ticket = await lockTicket(tx, actor, found.ticketId);
    await recheck?.(tx);
    assertEditable(ticket);
    // 잠금을 기다리는 사이에 이미 지워졌으면 감사 로그를 한 번 더 남기지 않는다.
    const [deleted] = await tx
      .delete(ticketComments)
      .where(own)
      .returning({ isInternal: ticketComments.isInternal });
    if (!deleted) throw new AppError('NOT_FOUND');
    await writeAudit(tx, req, {
      action: 'COMMENT_DELETE',
      entityType: 'ticket',
      entityId: found.ticketId,
      after: { commentId: target.commentId, isInternal: deleted.isInternal },
    });
  });
}

/** 본 데까지만 읽은 것으로 한다. 다른 창에서 더 나중까지 읽었으면 되돌리지 않는다. */
export async function markRead(db: Db, user: User, ticketId: number, upTo: Date) {
  const [ticket] = await db
    .select({ id: tickets.id })
    .from(tickets)
    .where(and(eq(tickets.id, ticketId), visibleTickets(user)));
  if (!ticket) throw new AppError('NOT_FOUND');
  const readAt = new Date(Math.min(upTo.getTime(), Date.now()));
  await db
    .insert(ticketReads)
    .values({ userId: user.id, ticketId, readAt })
    .onConflictDoUpdate({
      target: [ticketReads.userId, ticketReads.ticketId],
      set: { readAt: sql`greatest(${ticketReads.readAt}, excluded.read_at)` },
    });
}

export function setAssetLink(
  db: Db,
  user: User,
  ticketId: number,
  assetId: number,
  linked: boolean,
) {
  return db.transaction(async (tx) => {
    assertEditable(await lockTicket(tx, user, ticketId));
    const [asset] = await tx
      .select({ assetTag: assets.assetTag })
      .from(assets)
      .where(eq(assets.id, assetId));
    if (!asset) throw new AppError('INVALID_REFERENCE');
    const changed = linked
      ? await tx
          .insert(ticketAssets)
          .values({ ticketId, assetId, linkedBy: user.id })
          .onConflictDoNothing()
          .returning()
      : await tx
          .delete(ticketAssets)
          .where(and(eq(ticketAssets.ticketId, ticketId), eq(ticketAssets.assetId, assetId)))
          .returning();
    if (changed.length === 0) return;
    await addEvent(
      tx,
      ticketId,
      user,
      linked ? 'ASSET_LINK' : 'ASSET_UNLINK',
      linked ? { toValue: asset.assetTag } : { fromValue: asset.assetTag },
    );
  });
}

export function addWorkLog(
  db: Db,
  user: User,
  ticketId: number,
  body: z.output<typeof workLogRequest>,
) {
  const length = body.endedAt.getTime() - body.startedAt.getTime();
  // 브라우저와 서버 시계 차이를 1분까지 봐준다.
  if (length < 60_000 || length > 24 * 3_600_000 || body.endedAt.getTime() > Date.now() + 60_000)
    throw new AppError('WORK_LOG_PERIOD');
  return db.transaction(async (tx) => {
    const ticket = await lockTicket(tx, user, ticketId);
    assertEditable(ticket);
    if (ticket.status === 'NEW') throw new AppError('WORK_LOG_NOT_ASSIGNED');
    const log = one(
      await tx
        .insert(workLogs)
        .values({ ticketId, agentId: user.id, ...body })
        .returning({ id: workLogs.id }),
    );
    return log;
  });
}

/** 잘못 적은 본인 기록만 지울 수 있다. 실적이 바뀌므로 감사 로그에 남긴다. 지울 증빙 파일의 키를 돌려준다. */
export function deleteWorkLog(db: Db, req: FastifyRequest, user: User, workLogId: number) {
  return db.transaction(async (tx) => {
    const [log] = await tx
      .select()
      .from(workLogs)
      .where(and(eq(workLogs.id, workLogId), eq(workLogs.agentId, user.id)));
    if (!log) throw new AppError('NOT_FOUND');
    assertEditable(await lockTicket(tx, user, log.ticketId));
    // 증빙은 IT팀 전용이다. 연결만 끊으면 요청자에게 보이게 되므로 함께 지운다.
    const files = await tx
      .delete(attachments)
      .where(eq(attachments.workLogId, workLogId))
      .returning({ storageKey: attachments.storageKey, originalName: attachments.originalName });
    // 잠금을 기다리는 사이에 이미 지워졌으면 감사 로그를 한 번 더 남기지 않는다.
    const deleted = await tx.delete(workLogs).where(eq(workLogs.id, workLogId)).returning();
    if (deleted.length === 0) throw new AppError('NOT_FOUND');
    await writeAudit(tx, req, {
      action: 'WORK_LOG_DELETE',
      entityType: 'ticket',
      entityId: log.ticketId,
      before: { ...log, files: files.map((f) => f.originalName) },
    });
    return files.map((f) => f.storageKey);
  });
}

/** 요청자가 정해진 기간 동안 확인하지 않은 해결 건을 시스템이 종결한다. 시각은 해결할 때 정해진다. */
export function autoCloseTickets(db: Db) {
  return db.transaction(async (tx) => {
    const closed = await tx
      .update(tickets)
      .set({ status: 'CLOSED', closedAt: new Date(), version: sql`${tickets.version} + 1` })
      .where(
        and(
          eq(tickets.kind, 'REQUEST'),
          eq(tickets.status, 'RESOLVED'),
          lte(tickets.autoCloseAt, sql`now()`),
        ),
      )
      .returning({ id: tickets.id });
    for (const { id } of closed) {
      await addEvent(tx, id, 'SYSTEM', 'STATUS', {
        fromValue: 'RESOLVED' satisfies TicketStatus,
        toValue: 'CLOSED' satisfies TicketStatus,
      });
    }
    return closed.length;
  });
}
