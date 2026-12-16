import {
  can,
  type CurrentUser,
  TICKET_TRANSITIONS,
  type TicketAsset,
  type TicketListQuery,
  USER_ROLES,
} from '@itoc/shared';
import { and, asc, count, desc, eq, inArray, isNotNull, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client.ts';
import {
  assets,
  attachments,
  categories,
  departments,
  ipAddresses,
  locations,
  subnets,
  ticketAssets,
  ticketComments,
  ticketEvents,
  tickets,
  users,
  vlans,
  workLogs,
} from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { ticketConditions, visibleTickets } from './filter.ts';
import { actorsOf, isStaff } from './service.ts';

type User = Pick<CurrentUser, 'id' | 'role'>;

const requester = alias(users, 'requester');
const assignee = alias(users, 'assignee');
const creator = alias(users, 'creator');

const listColumns = {
  id: tickets.id,
  ticketNo: tickets.ticketNo,
  kind: tickets.kind,
  title: tickets.title,
  status: tickets.status,
  priority: tickets.priority,
  categoryCode: categories.code,
  categoryName: categories.name,
  requesterName: requester.name,
  departmentName: departments.name,
  assigneeId: tickets.assigneeId,
  assigneeName: assignee.name,
  isSensitive: tickets.isSensitive,
  reopenCount: tickets.reopenCount,
  dueAt: tickets.dueAt,
  createdAt: tickets.createdAt,
  resolvedAt: tickets.resolvedAt,
};

export async function listTickets(db: Db, user: User, query: TicketListQuery) {
  const where = and(visibleTickets(user), ticketConditions(query, user.id));
  const order = {
    newest: [desc(tickets.createdAt)],
    oldest: [asc(tickets.createdAt)],
    due: [sql`${tickets.dueAt} ASC NULLS LAST`],
    priority: [asc(tickets.priority), sql`${tickets.dueAt} ASC NULLS LAST`],
  }[query.sort];
  const [total] = await db.select({ n: count() }).from(tickets).where(where);
  const items = await db
    .select(listColumns)
    .from(tickets)
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .leftJoin(requester, eq(requester.id, tickets.requesterId))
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
export const ipsOfAssets = (db: Db, assetIds: number[]) =>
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

async function linkedAssets(db: Db, user: User, ticketId: number): Promise<TicketAsset[]> {
  const rows = await db
    .select({
      id: assets.id,
      assetTag: assets.assetTag,
      type: assets.type,
      manufacturer: assets.manufacturer,
      model: assets.model,
      status: assets.status,
      hostname: assets.hostname,
      userName: users.name,
      location: locationLabel,
    })
    .from(ticketAssets)
    .innerJoin(assets, eq(assets.id, ticketAssets.assetId))
    .leftJoin(users, eq(users.id, assets.currentUserId))
    .leftJoin(locations, eq(locations.id, assets.locationId))
    .where(eq(ticketAssets.ticketId, ticketId))
    .orderBy(assets.assetTag);
  const basic = (row: (typeof rows)[number]) => ({
    id: row.id,
    assetTag: row.assetTag,
    type: row.type,
    manufacturer: row.manufacturer,
    model: row.model,
  });
  if (!can(user.role, 'asset.read') || rows.length === 0) return rows.map(basic);

  const ids = rows.map((r) => r.id);
  const ips = await ipsOfAssets(db, ids);
  const history = await db
    .select({
      assetId: ticketAssets.assetId,
      id: tickets.id,
      ticketNo: tickets.ticketNo,
      title: tickets.title,
      status: tickets.status,
      createdAt: tickets.createdAt,
    })
    .from(ticketAssets)
    .innerJoin(tickets, eq(tickets.id, ticketAssets.ticketId))
    .where(and(inArray(ticketAssets.assetId, ids), ne(tickets.id, ticketId), visibleTickets(user)))
    .orderBy(desc(tickets.createdAt));
  return rows.map((row) => ({
    ...basic(row),
    staff: {
      status: row.status,
      hostname: row.hostname,
      userName: row.userName,
      location: row.location,
      ips: ips.filter((ip) => ip.assetId === row.id),
      history: history.filter((h) => h.assetId === row.id).slice(0, 5),
    },
  }));
}

export async function getTicket(db: Db, user: User, ticketId: number) {
  const [ticket] = await db
    .select({
      ...listColumns,
      version: tickets.version,
      description: tickets.description,
      categoryId: tickets.categoryId,
      requesterId: tickets.requesterId,
      createdByName: creator.name,
      contactPhone: tickets.contactPhone,
      locationText: tickets.locationText,
      scheduledFor: tickets.scheduledFor,
      firstResponseAt: tickets.firstResponseAt,
      closedAt: tickets.closedAt,
      resolutionSummary: tickets.resolutionSummary,
    })
    .from(tickets)
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .innerJoin(creator, eq(creator.id, tickets.createdBy))
    .leftJoin(requester, eq(requester.id, tickets.requesterId))
    .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
    .leftJoin(departments, eq(departments.id, tickets.requesterDepartmentId))
    .where(and(eq(tickets.id, ticketId), visibleTickets(user)));
  if (!ticket) throw new AppError('NOT_FOUND');
  const staff = isStaff(user);

  const comments = await db
    .select({
      id: ticketComments.id,
      authorName: users.name,
      authorRole: users.role,
      body: ticketComments.body,
      isInternal: ticketComments.isInternal,
      createdAt: ticketComments.createdAt,
    })
    .from(ticketComments)
    .innerJoin(users, eq(users.id, ticketComments.authorId))
    .where(
      and(
        eq(ticketComments.ticketId, ticketId),
        can(user.role, 'ticket.internalNote') ? undefined : eq(ticketComments.isInternal, false),
      ),
    )
    .orderBy(ticketComments.id);

  const events = await db
    .select({
      id: ticketEvents.id,
      actorName: users.name,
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
    comments: comments.map(({ authorRole, ...c }) => ({
      ...c,
      authorIsStaff: can(authorRole, 'ticket.work'),
    })),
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
        uploaderName: users.name,
        workLogId: attachments.workLogId,
        createdAt: attachments.createdAt,
      })
      .from(attachments)
      .innerJoin(users, eq(users.id, attachments.uploaderId))
      .where(and(eq(attachments.ticketId, ticketId), visibleAttachments(user)))
      .orderBy(attachments.id),
    assets: await linkedAssets(db, user, ticketId),
    workLogs: staff
      ? (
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
        ).map((w) => ({ ...w, minutes: w.minutes ?? 0 }))
      : [],
    transitions: TICKET_TRANSITIONS.filter(
      (t) =>
        t.from === ticket.status &&
        t.actors[ticket.kind].some((actor) => actorsOf(user, ticket).includes(actor)),
    ).map((t) => ({ to: t.to, requires: t.requires ?? null })),
  };
}

/** 작업 증빙은 IT팀만 본다. */
export const visibleAttachments = (user: User) =>
  isStaff(user) ? undefined : sql`${attachments.workLogId} IS NULL`;

/** 해결된 비슷한 건. 제안일 뿐이며 조회 범위는 목록과 같다. */
export async function similarTickets(db: Db, user: User, ticketId: number) {
  const { title, description } = await getTicket(db, user, ticketId);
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

const STAFF_ROLES = USER_ROLES.filter((role) => can(role, 'ticket.work'));

/** 배정할 수 있는 사람과 지금 맡고 있는 미완료 건수 */
export const listAgents = (db: Db) =>
  db
    .select({
      id: users.id,
      name: users.name,
      departmentName: departments.name,
      openCount: sql<number>`(SELECT count(*)::int FROM tickets t WHERE t.assignee_id = ${users.id}
        AND t.status IN ('NEW','ASSIGNED','IN_PROGRESS','ON_HOLD'))`,
    })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(and(inArray(users.role, STAFF_ROLES), eq(users.isActive, true)))
    .orderBy(users.role, users.name);
