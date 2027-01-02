import {
  type CurrentUser,
  TICKET_TRANSITIONS,
  type TicketActor,
  type TicketAsset,
  type TicketKind,
  type TicketListQuery,
  type TicketStatus,
} from '@itoc/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  lte,
  ne,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client.ts';
import {
  assets,
  attachments,
  categories,
  departments,
  employees,
  ipAddresses,
  locations,
  seats,
  subnets,
  ticketAssets,
  ticketComments,
  ticketEvents,
  ticketReads,
  tickets,
  users,
  vlans,
  workLogs,
} from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { feedbackOf } from './feedback.ts';
import { isOpenTicket, ticketConditions, visibleTickets } from './filter.ts';

type User = Pick<CurrentUser, 'id' | 'role'>;

const assignee = alias(users, 'assignee');
const creator = alias(users, 'creator');
const verifier = alias(users, 'verifier');

/** 대장의 부서, 없으면 직원이 적은 부서 이름 */
export const requesterDepartment = sql<
  string | null
>`coalesce(${departments.name}, ${tickets.requesterDepartmentName})`;

/**
 * 이 사람이 읽지 않은 메시지와 사진 수. 맡았거나 한 번이라도 열어 본 요청만 센다.
 * 모든 요청을 세면 남이 맡은 일까지 안 읽음이 붙어 정작 내게 온 말이 묻힌다.
 * 1.1은 첨부 시각을 마이크로초까지 남겼다. 화면이 아는 밀리초로 잘라 비교해야 본 것이 읽음이 된다.
 */
const unreadCount = (me: number) =>
  sql<number>`(
  SELECT CASE WHEN r.read_at IS NULL AND ${tickets.assigneeId} IS DISTINCT FROM ${me} THEN 0 ELSE
    (SELECT count(*) FROM ${ticketComments} c WHERE c.ticket_id = ${tickets.id}
      AND c.author_id IS DISTINCT FROM ${me} AND c.created_at > coalesce(r.read_at, '-infinity'))
    + (SELECT count(*) FROM ${attachments} a WHERE a.ticket_id = ${tickets.id} AND a.work_log_id IS NULL
      AND a.uploader_id IS DISTINCT FROM ${me} AND date_trunc('milliseconds', a.created_at) > coalesce(r.read_at, '-infinity')) END
  FROM (SELECT 1) one LEFT JOIN ${ticketReads} r ON r.user_id = ${me} AND r.ticket_id = ${tickets.id}
)`.mapWith(Number);

const listColumns = {
  id: tickets.id,
  ticketNo: tickets.ticketNo,
  kind: tickets.kind,
  title: tickets.title,
  status: tickets.status,
  priority: tickets.priority,
  categoryCode: categories.code,
  categoryName: categories.name,
  requesterName: tickets.requesterName,
  departmentName: requesterDepartment,
  assigneeId: tickets.assigneeId,
  assigneeName: assignee.name,
  isSensitive: tickets.isSensitive,
  reopenCount: tickets.reopenCount,
  dueAt: tickets.dueAt,
  createdAt: tickets.createdAt,
  resolvedAt: tickets.resolvedAt,
};

export async function listTickets(db: Pick<Db, 'select'>, user: User, query: TicketListQuery) {
  const where = and(visibleTickets(user), ticketConditions(query, user.id));
  const order = {
    newest: [desc(tickets.createdAt)],
    oldest: [asc(tickets.createdAt)],
    due: [sql`${tickets.dueAt} ASC NULLS LAST`],
    priority: [asc(tickets.priority), sql`${tickets.dueAt} ASC NULLS LAST`],
  }[query.sort];
  const [total] = await db.select({ n: count() }).from(tickets).where(where);
  const items = await db
    .select({ ...listColumns, unreadCount: unreadCount(user.id) })
    .from(tickets)
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .leftJoin(departments, eq(departments.id, tickets.requesterDepartmentId))
    .where(where)
    .orderBy(...order, desc(tickets.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: total?.n ?? 0 };
}

export const locationLabel = sql<
  string | null
>`nullif(concat_ws(' ', ${locations.building}, ${locations.floor}, ${locations.room}), '')`;

/** 자산에 연결된 IP → 서브넷 → VLAN. 자산 상세에서도 쓴다. */
export const ipsOfAssets = (db: Pick<Db, 'select'>, assetIds: number[]) =>
  db
    .select({
      assetId: ipAddresses.assetId,
      id: ipAddresses.id,
      address: sql<string>`host(${ipAddresses.address})`,
      status: ipAddresses.status,
      hostname: ipAddresses.hostname,
      purpose: ipAddresses.purpose,
      subnetId: subnets.id,
      subnetCidr: subnets.cidr,
      subnetName: subnets.name,
      vlanNo: vlans.vlanNo,
      vlanName: vlans.name,
    })
    .from(ipAddresses)
    .innerJoin(subnets, eq(subnets.id, ipAddresses.subnetId))
    .leftJoin(vlans, eq(vlans.id, subnets.vlanId))
    .where(inArray(ipAddresses.assetId, assetIds))
    .orderBy(ipAddresses.address);

async function linkedAssets(
  db: Pick<Db, 'select'>,
  user: User,
  ticketId: number,
): Promise<TicketAsset[]> {
  const rows = await db
    .select({
      id: assets.id,
      assetTag: assets.assetTag,
      type: assets.type,
      manufacturer: assets.manufacturer,
      model: assets.model,
      status: assets.status,
      hostname: assets.hostname,
      userName: employees.name,
      location: locationLabel,
    })
    .from(ticketAssets)
    .innerJoin(assets, eq(assets.id, ticketAssets.assetId))
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .leftJoin(locations, eq(locations.id, assets.locationId))
    .where(eq(ticketAssets.ticketId, ticketId))
    .orderBy(assets.assetTag);
  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.id);
  const ips = await ipsOfAssets(db, ids);
  const recent = db
    .select({
      assetId: ticketAssets.assetId,
      id: tickets.id,
      ticketNo: tickets.ticketNo,
      title: tickets.title,
      status: tickets.status,
      createdAt: tickets.createdAt,
      nth: sql<number>`row_number() OVER (PARTITION BY ${ticketAssets.assetId} ORDER BY ${tickets.createdAt} DESC, ${tickets.id} DESC)`.as(
        'nth',
      ),
    })
    .from(ticketAssets)
    .innerJoin(tickets, eq(tickets.id, ticketAssets.ticketId))
    .where(and(inArray(ticketAssets.assetId, ids), ne(tickets.id, ticketId), visibleTickets(user)))
    .as('recent');
  const history = await db.select().from(recent).where(lte(recent.nth, 5)).orderBy(recent.nth);
  return rows.map((row) => ({
    ...row,
    ips: ips.filter((ip) => ip.assetId === row.id),
    history: history.filter((h) => h.assetId === row.id),
  }));
}

export async function getTicket(db: Pick<Db, 'select'>, user: User, ticketId: number) {
  const [ticket] = await db
    .select({
      ...listColumns,
      unreadCount: unreadCount(user.id),
      version: tickets.version,
      description: tickets.description,
      categoryId: tickets.categoryId,
      requesterId: tickets.requesterId,
      requesterEmployeeNo: employees.employeeNo,
      requesterPhone: employees.phone,
      requesterSeatId: seats.id,
      createdByName: creator.name,
      channel: tickets.channel,
      clientIp: sql<string | null>`host(${tickets.clientIp})`,
      requiresIdentityCheck: categories.requiresIdentityCheck,
      identityMethod: tickets.identityMethod,
      identityVerifiedAt: tickets.identityVerifiedAt,
      identityVerifiedByName: verifier.name,
      contactPhone: tickets.contactPhone,
      locationText: tickets.locationText,
      scheduledFor: tickets.scheduledFor,
      firstResponseAt: tickets.firstResponseAt,
      closedAt: tickets.closedAt,
      autoCloseAt: tickets.autoCloseAt,
      resolutionSummary: tickets.resolutionSummary,
    })
    .from(tickets)
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .leftJoin(creator, eq(creator.id, tickets.createdBy))
    .leftJoin(verifier, eq(verifier.id, tickets.identityVerifiedBy))
    .leftJoin(employees, eq(employees.id, tickets.requesterId))
    .leftJoin(seats, eq(seats.employeeId, tickets.requesterId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .leftJoin(departments, eq(departments.id, tickets.requesterDepartmentId))
    .where(and(eq(tickets.id, ticketId), visibleTickets(user)));
  if (!ticket) throw new AppError('NOT_FOUND');

  const comments = await db
    .select({
      id: ticketComments.id,
      authorName: sql<string>`coalesce(${users.name}, ${ticket.requesterName}, '')`,
      byRequester: sql<boolean>`${ticketComments.authorId} IS NULL`,
      mine: sql<boolean>`${ticketComments.authorId} IS NOT DISTINCT FROM ${user.id}`,
      body: ticketComments.body,
      isInternal: ticketComments.isInternal,
      createdAt: ticketComments.createdAt,
    })
    .from(ticketComments)
    .leftJoin(users, eq(users.id, ticketComments.authorId))
    .where(eq(ticketComments.ticketId, ticketId))
    .orderBy(ticketComments.id);

  const events = await db
    .select({
      id: ticketEvents.id,
      actorName: users.name,
      byRequester: ticketEvents.byRequester,
      type: ticketEvents.type,
      fromValue: ticketEvents.fromValue,
      toValue: ticketEvents.toValue,
      reason: ticketEvents.reason,
      createdAt: ticketEvents.createdAt,
    })
    .from(ticketEvents)
    .leftJoin(users, eq(users.id, ticketEvents.actorId))
    .where(eq(ticketEvents.ticketId, ticketId))
    .orderBy(ticketEvents.createdAt, ticketEvents.id);
  // 담당자 변경은 사용자 id로 저장되어 있어 이름으로 바꿔 보낸다.
  const assigneeIds = events
    .filter((e) => e.type === 'ASSIGNEE')
    .flatMap((e) => [e.fromValue, e.toValue])
    .filter((v) => v !== null)
    .map(Number);
  const names = new Map(
    assigneeIds.length === 0
      ? []
      : (
          await db
            .select({ id: users.id, name: users.name })
            .from(users)
            .where(inArray(users.id, assigneeIds))
        ).map((u) => [String(u.id), u.name]),
  );
  const nameOf = (v: string | null) => (v === null ? null : (names.get(v) ?? v));

  return {
    ...ticket,
    comments,
    events: events.map((e) =>
      e.type === 'ASSIGNEE'
        ? { ...e, fromValue: nameOf(e.fromValue), toValue: nameOf(e.toValue) }
        : e,
    ),
    attachments: await db
      .select({
        id: attachments.id,
        originalName: attachments.originalName,
        sizeBytes: attachments.sizeBytes,
        uploaderName: sql<string>`coalesce(${users.name}, ${ticket.requesterName}, '')`,
        byRequester: sql<boolean>`${attachments.uploaderId} IS NULL`,
        mine: sql<boolean>`${attachments.uploaderId} IS NOT DISTINCT FROM ${user.id}`,
        workLogId: attachments.workLogId,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .leftJoin(users, eq(users.id, attachments.uploaderId))
      .where(eq(attachments.ticketId, ticketId))
      .orderBy(attachments.id),
    feedback: await feedbackOf(db, ticketId, user, ticket.assigneeId),
    assets: await linkedAssets(db, user, ticketId),
    workLogs: (
      await db
        .select({
          id: workLogs.id,
          agentId: workLogs.agentId,
          agentName: users.name,
          startedAt: workLogs.startedAt,
          endedAt: workLogs.endedAt,
          minutes: workLogs.minutes,
          activity: workLogs.activity,
        })
        .from(workLogs)
        .innerJoin(users, eq(users.id, workLogs.agentId))
        .where(eq(workLogs.ticketId, ticketId))
        .orderBy(workLogs.startedAt)
    ).map((w) => ({ ...w, minutes: w.minutes ?? 0 })),
    transitions: transitionsFor('STAFF', ticket.kind, ticket.status),
  };
}

export const transitionsFor = (actor: TicketActor, kind: TicketKind, status: TicketStatus) =>
  TICKET_TRANSITIONS.filter((t) => t.from === status && t.actors[kind].includes(actor)).map(
    (t) => ({ to: t.to, requires: t.requires ?? null }),
  );

/** 해결된 비슷한 건. 제안일 뿐이며 조회 범위는 목록과 같다. */
export async function similarTickets(db: Pick<Db, 'select'>, user: User, ticketId: number) {
  const [source] = await db
    .select({ title: tickets.title, description: tickets.description })
    .from(tickets)
    .where(and(eq(tickets.id, ticketId), visibleTickets(user)));
  if (!source) throw new AppError('NOT_FOUND');
  const { title, description } = source;
  const score = sql<number>`similarity(${tickets.title}, ${title}) * 2 + similarity(${tickets.description}, ${description})`;
  return db
    .select({
      id: tickets.id,
      ticketNo: tickets.ticketNo,
      title: tickets.title,
      resolutionSummary: tickets.resolutionSummary,
      resolvedAt: tickets.resolvedAt,
    })
    .from(tickets)
    .where(
      and(
        visibleTickets(user),
        ne(tickets.id, ticketId),
        isNotNull(tickets.resolvedAt),
        sql`similarity(${tickets.title}, ${title}) > 0.3`,
      ),
    )
    .orderBy(desc(score), desc(tickets.resolvedAt))
    .limit(5);
}

const resolvedToday = sql`(${tickets.resolvedAt} AT TIME ZONE 'Asia/Seoul')::date = (now() AT TIME ZONE 'Asia/Seoul')::date`;
const countIf = (condition: SQL | undefined) => count(sql`(${condition}) OR NULL`);

/**
 * 배정할 수 있는 사람과 지금 맡고 있는 건수. 보는 사람이 열 수 있는 요청만 센다.
 * 모두 세면 볼 수 없는 민감 요청이 누구에게 있고 언제 끝났는지 숫자로 드러난다.
 */
export const listAgents = (db: Pick<Db, 'select'>, user: User) =>
  db
    .select({
      id: users.id,
      name: users.name,
      role: users.role,
      openCount: countIf(isOpenTicket()),
      inProgressCount: countIf(eq(tickets.status, 'IN_PROGRESS')),
      onHoldCount: countIf(eq(tickets.status, 'ON_HOLD')),
      doneTodayCount: countIf(resolvedToday),
    })
    .from(users)
    .leftJoin(
      tickets,
      and(
        eq(tickets.assigneeId, users.id),
        or(isOpenTicket(), resolvedToday),
        visibleTickets(user),
      ),
    )
    .where(eq(users.isActive, true))
    .groupBy(users.id)
    .orderBy(users.role, users.name);
