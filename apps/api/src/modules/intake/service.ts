import { type intakeRequest, maskName } from '@itoc/shared';
import { and, count, desc, eq, gt, inArray, max, ne, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  assets,
  attachments,
  categories,
  departments,
  employees,
  ipAddresses,
  requesterSessions,
  requesterSessionTickets,
  ticketAssets,
  ticketComments,
  ticketEvents,
  tickets,
  users,
} from '../../db/schema.ts';
import { accessCodeFor, hashAccessCode } from '../../lib/access-code.ts';
import { dbError } from '../../lib/db-errors.ts';
import { AppError } from '../../lib/errors.ts';
import { lockKey } from '../../lib/locks.ts';
import { isOpenTicket } from '../tickets/filter.ts';
import { transitionsFor } from '../tickets/queries.ts';
import { employeeAssets, insertRequest, type Tx } from '../tickets/service.ts';
import { inMySessions, myTicketId, readFormToken } from './access.ts';

const basicAsset = {
  id: assets.id,
  assetTag: assets.assetTag,
  type: assets.type,
  manufacturer: assets.manufacturer,
  model: assets.model,
};

/** IPv4로 들어온 주소가 ::ffff:10.0.0.1 꼴로 보일 수 있다. */
const clientIp = (req: FastifyRequest) => req.ip.replace(/^::ffff:/, '');

/** 접속 IP가 대장에 할당된 장비라면 그 장비와 사용자. 공용 PC나 옮긴 자리일 수 있으므로 추정일 뿐이다. */
export async function deviceByIp(db: Db | Tx, req: FastifyRequest) {
  const [device] = await db
    .select({ ...basicAsset, employeeId: employees.id })
    .from(ipAddresses)
    .innerJoin(assets, eq(assets.id, ipAddresses.assetId))
    .leftJoin(
      employees,
      and(eq(employees.id, assets.currentEmployeeId), eq(employees.isActive, true)),
    )
    .where(
      and(
        sql`${ipAddresses.address} = ${clientIp(req)}::inet`,
        eq(ipAddresses.status, 'ASSIGNED'),
        eq(assets.status, 'IN_USE'),
        inArray(assets.type, ['DESKTOP', 'LAPTOP']),
      ),
    );
  return device ?? null;
}

export const employeeDevices = (db: Db, employeeId: number) =>
  db
    .select({
      ...basicAsset,
      shared: sql<boolean>`${assets.currentEmployeeId} IS DISTINCT FROM ${employeeId}`,
    })
    .from(assets)
    .where(and(employeeAssets(employeeId), ne(assets.status, 'RETIRED')))
    .orderBy(sql`6`, assets.type, assets.assetTag);

const activeEmployee = (employeeNo: string) =>
  and(eq(employees.employeeNo, employeeNo), eq(employees.isActive, true));

const compact = (text: string) => text.replace(/\s/g, '').toLowerCase();

/** 적은 부서 이름을 대장의 부서와 맞춘다. 띄어쓰기와 대소문자는 무시한다. */
async function findDepartment(tx: Tx, name: string) {
  const rows = await tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(eq(departments.isActive, true));
  return rows.find((d) => compact(d.name) === compact(name))?.id;
}

export async function employeeHint(db: Db, by: { id: number } | { employeeNo: string }) {
  const [employee] = await db
    .select({ id: employees.id, name: employees.name, departmentName: departments.name })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where('id' in by ? eq(employees.id, by.id) : activeEmployee(by.employeeNo));
  if (!employee) return null;
  return {
    maskedName: maskName(employee.name),
    departmentName: employee.departmentName,
    devices: await employeeDevices(db, employee.id),
  };
}

// 같은 사내 IP를 여러 명이 함께 쓸 수 있어, IP 하나가 아니라 'IP + 요청자'로 센다.
const SAME_REQUESTER_LIMIT = 5;
const LIMIT_MINUTES = 10;
const DUPLICATE_MINUTES = 30;

export async function submit(
  db: Db,
  req: FastifyRequest,
  body: z.output<typeof intakeRequest>,
  secret: string,
  /** 요청을 만든 트랜잭션 안에서 이 브라우저와 연결한다. */
  link: (tx: Tx, ticketId: number) => Promise<void>,
) {
  const {
    formToken,
    retryKey,
    name,
    departmentName,
    employeeNo,
    remember: _,
    confirmDuplicate,
    ...fields
  } = body;
  const submissionId = readFormToken(formToken, secret);
  const accessCode = accessCodeFor(submissionId, retryKey, secret);

  /** 응답을 못 받아 다시 보낸 경우. 새로 만들지 않고 같은 번호와 코드를 돌려준다. */
  const alreadySubmitted = async (tx: Tx) => {
    const [ticket] = await tx
      .select({ id: tickets.id, ticketNo: tickets.ticketNo, codeHash: tickets.accessCodeHash })
      .from(tickets)
      .where(eq(tickets.submissionId, submissionId))
      .for('update');
    if (!ticket) return null;
    // 확인코드를 재발급했거나, 접수한 본인이 다시 보낸 것이 아니면 이 화면으로 다시 열 수 없다.
    if (ticket.codeHash !== hashAccessCode(accessCode)) throw new AppError('FORM_EXPIRED');
    await link(tx, ticket.id);
    return { ticketNo: ticket.ticketNo, accessCode };
  };
  // 공백으로 보는 문자가 Node와 PostgreSQL이 달라서(U+00A0 등) 비교할 이름은 모두 DB에서 정리한다.
  const nameKey = (value: unknown) => sql`lower(regexp_replace(${value}, '\\s', '', 'g'))`;

  try {
    return await db.transaction(async (tx) => {
      // 같은 이름의 접수를 한 줄로 세운다. 아래의 횟수 제한과 중복 확인은 조회한 뒤 저장하므로,
      // 세우지 않으면 창 여러 개에서 동시에 보낸 접수가 모두 통과한다.
      await lockKey(tx, sql`'intake:' || ${nameKey(name)}`);
      const previous = await alreadySubmitted(tx);
      if (previous) return previous;

      const device = await deviceByIp(tx, req);
      // 적은 사번, 없으면 이 PC의 사용자. 본인 인증이 아니므로 적은 이름까지 같을 때만 직원 대장과 연결한다.
      // 이름이 다르다고 알려 주면 남의 이름을 맞혀 볼 수 있으므로, 연결하지 않고 적은 이름으로 접수한다.
      const who = employeeNo
        ? activeEmployee(employeeNo)
        : device?.employeeId
          ? eq(employees.id, device.employeeId)
          : undefined;
      const [found] = who
        ? await tx.select({ id: employees.id, name: employees.name }).from(employees).where(who)
        : [];
      if (employeeNo && !found) throw new AppError('EMPLOYEE_NOT_FOUND');
      const employeeId = found && compact(found.name) === compact(name) ? found.id : undefined;
      const departmentId = await findDepartment(tx, departmentName);

      // 직원 대장과 연결됐는지에 따라 기준이 달라지면 이름이 맞는지 드러나므로, 항상 적은 이름으로 센다.
      const sameRequester = and(
        eq(tickets.channel, 'PORTAL'),
        sql`${nameKey(tickets.requesterName)} = ${nameKey(name)}`,
      );
      const since = (minutes: number) =>
        gt(tickets.createdAt, sql`now() - make_interval(mins => ${minutes})`);
      const [recent] = await tx
        .select({ n: count() })
        .from(tickets)
        .where(
          and(
            sameRequester,
            since(LIMIT_MINUTES),
            sql`${tickets.clientIp} = ${clientIp(req)}::inet`,
          ),
        );
      if ((recent?.n ?? 0) >= SAME_REQUESTER_LIMIT) throw new AppError('TOO_MANY_REQUESTS');
      if (!confirmDuplicate) {
        const [same] = await tx
          .select({ n: count() })
          .from(tickets)
          .where(
            and(
              sameRequester,
              since(DUPLICATE_MINUTES),
              isOpenTicket(),
              eq(tickets.title, fields.title),
              eq(tickets.description, fields.description),
            ),
          );
        if (same?.n) throw new AppError('DUPLICATE_REQUEST');
      }

      const ticket = await insertRequest(tx, 'REQUESTER', {
        ...fields,
        requester: {
          name,
          employeeId,
          departmentId,
          departmentName: departmentId ? undefined : departmentName,
        },
        channel: 'PORTAL',
        clientIp: clientIp(req),
        submissionId,
        accessCode,
        deviceId: device?.id,
        devicesOf: found?.id,
      });
      await link(tx, ticket.id);
      return { ticketNo: ticket.ticketNo, accessCode };
    });
  } catch (err) {
    // 이름을 고쳐 거의 동시에 다시 보낸 경우 먼저 저장된 쪽을 돌려준다.
    const winner =
      dbError(err).constraint === 'tickets_submission_unique'
        ? await db.transaction(alreadySubmitted)
        : null;
    if (winner) return winner;
    throw err;
  }
}

export async function myTickets(db: Db, req: FastifyRequest) {
  const seenAt = max(requesterSessionTickets.seenAt);
  return db
    .select({
      ticketNo: tickets.ticketNo,
      title: tickets.title,
      status: tickets.status,
      createdAt: tickets.createdAt,
      remembered: sql<boolean>`bool_or(${requesterSessions.remember})`,
      hasUpdate: sql<boolean>`(
        EXISTS (SELECT 1 FROM ${ticketComments} c WHERE c.ticket_id = ${tickets.id}
          AND c.author_id IS NOT NULL AND NOT c.is_internal AND c.created_at > ${seenAt})
        OR EXISTS (SELECT 1 FROM ${ticketEvents} e WHERE e.ticket_id = ${tickets.id}
          AND e.type IN ('STATUS','REOPEN') AND NOT e.by_requester AND e.created_at > ${seenAt}))`,
    })
    .from(requesterSessionTickets)
    .innerJoin(requesterSessions, eq(requesterSessions.id, requesterSessionTickets.sessionId))
    .innerJoin(tickets, eq(tickets.id, requesterSessionTickets.ticketId))
    .where(inMySessions(req))
    .groupBy(tickets.id)
    .orderBy(desc(tickets.createdAt))
    .limit(50);
}

export function getMyTicket(db: Db, req: FastifyRequest, ticketNo: string) {
  // 요청을 잠그고 '봤음'을 남긴 뒤에 답변을 읽는다. 그 사이 저장 중이던 답변이
  // 화면에는 없는데 본 것으로 처리되어 새 소식 표시가 빠지는 일을 막는다.
  return db.transaction(async (tx) => {
    const ticketId = await myTicketId(tx, req, ticketNo);
    const [ticket] = await tx
      .select({
        ticketNo: tickets.ticketNo,
        title: tickets.title,
        description: tickets.description,
        status: tickets.status,
        categoryCode: categories.code,
        categoryName: categories.name,
        requesterName: tickets.requesterName,
        assigneeName: users.name,
        requiresIdentityCheck: categories.requiresIdentityCheck,
        dueAt: tickets.dueAt,
        createdAt: tickets.createdAt,
        resolvedAt: tickets.resolvedAt,
        autoCloseAt: tickets.autoCloseAt,
        resolutionSummary: tickets.resolutionSummary,
        version: tickets.version,
      })
      .from(tickets)
      .innerJoin(categories, eq(categories.id, tickets.categoryId))
      .leftJoin(users, eq(users.id, tickets.assigneeId))
      .where(eq(tickets.id, ticketId))
      .for('share', { of: tickets });
    if (!ticket) throw new AppError('NOT_FOUND');

    const sessions = await tx
      .select({ id: requesterSessions.id, remember: requesterSessions.remember })
      .from(requesterSessionTickets)
      .innerJoin(requesterSessions, eq(requesterSessions.id, requesterSessionTickets.sessionId))
      .where(and(inMySessions(req), eq(requesterSessionTickets.ticketId, ticketId)));
    // 잠금을 기다리는 사이에 확인코드가 재발급되어 이 브라우저가 끊겼다.
    if (sessions.length === 0) throw new AppError('NOT_FOUND');
    await tx
      .update(requesterSessionTickets)
      .set({ seenAt: new Date() })
      .where(
        and(
          eq(requesterSessionTickets.ticketId, ticketId),
          inArray(
            requesterSessionTickets.sessionId,
            sessions.map((s) => s.id),
          ),
        ),
      );

    const events = await tx
      .select({
        id: ticketEvents.id,
        type: ticketEvents.type,
        toStatus: sql<typeof ticket.status>`${ticketEvents.toValue}`,
        actorId: ticketEvents.actorId,
        byRequester: ticketEvents.byRequester,
        reason: ticketEvents.reason,
        createdAt: ticketEvents.createdAt,
      })
      .from(ticketEvents)
      .where(
        and(
          eq(ticketEvents.ticketId, ticketId),
          inArray(ticketEvents.type, ['CREATED', 'STATUS', 'REOPEN']),
        ),
      )
      .orderBy(ticketEvents.createdAt, ticketEvents.id);

    return {
      ...ticket,
      // 남의 사번으로 접수한 사람에게 전체 이름을 알려주지 않는다.
      requesterName: maskName(ticket.requesterName ?? ''),
      remembered: sessions.some((s) => s.remember),
      assets: await tx
        .select(basicAsset)
        .from(ticketAssets)
        .innerJoin(assets, eq(assets.id, ticketAssets.assetId))
        .where(eq(ticketAssets.ticketId, ticketId))
        .orderBy(assets.assetTag),
      comments: await tx
        .select({
          id: ticketComments.id,
          staffName: users.name,
          body: ticketComments.body,
          createdAt: ticketComments.createdAt,
        })
        .from(ticketComments)
        .leftJoin(users, eq(users.id, ticketComments.authorId))
        .where(and(eq(ticketComments.ticketId, ticketId), eq(ticketComments.isInternal, false)))
        .orderBy(ticketComments.id),
      events: events.map(({ type, actorId, byRequester, ...e }) => ({
        ...e,
        reopened: type === 'REOPEN',
        by: byRequester
          ? ('REQUESTER' as const)
          : actorId
            ? ('STAFF' as const)
            : ('SYSTEM' as const),
      })),
      attachments: await tx
        .select({
          id: attachments.id,
          originalName: attachments.originalName,
          sizeBytes: attachments.sizeBytes,
          byRequester: sql<boolean>`${attachments.uploaderId} IS NULL`,
          createdAt: attachments.createdAt,
        })
        .from(attachments)
        .where(and(eq(attachments.ticketId, ticketId), publicAttachments))
        .orderBy(attachments.id),
      transitions: transitionsFor('REQUESTER', 'REQUEST', ticket.status),
    };
  });
}

/** 작업 증빙과 내부 메모에 딸린 파일은 IT팀만 본다. */
const publicAttachments = sql`${attachments.workLogId} IS NULL AND NOT EXISTS (
  SELECT 1 FROM ${ticketComments} c WHERE c.id = ${attachments.commentId} AND c.is_internal)`;

/** 첨부 다운로드 조건: 이 브라우저가 볼 수 있는 요청의 공개 첨부 */
export const myAttachments = (db: Db, req: FastifyRequest) =>
  and(
    publicAttachments,
    inArray(
      attachments.ticketId,
      db
        .select({ id: requesterSessionTickets.ticketId })
        .from(requesterSessionTickets)
        .innerJoin(requesterSessions, eq(requesterSessions.id, requesterSessionTickets.sessionId))
        .where(inMySessions(req)),
    ),
  );
