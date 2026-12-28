import {
  type AssetFilter,
  type CurrentUser,
  type DailyCount,
  type FeedbackFilter,
  type BlockListQuery,
  IP_STATUSES,
  type Metric,
  type MetricName,
  PC_STATES,
  RECURRING_MIN,
  type TicketFilter,
  type TicketStatus,
  WORKING_STATUSES,
} from '@itoc/shared';
import { and, count, desc, eq, isNotNull, isNull, type SQL, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import {
  aiBlocks,
  aiDevices,
  aiSkills,
  assets,
  auditLogs,
  categories,
  departments,
  ticketAssets,
  ticketFeedback,
  tickets,
  workLogs,
} from '../../db/schema.ts';
import { listPcs } from '../ai/checks.ts';
import { blockConditions } from '../ai/guard.ts';
import { assetConditions } from '../assets/service.ts';
import { listSubnets } from '../network/service.ts';
import { feedbackConditions } from '../tickets/feedback.ts';
import { inDays, ticketConditions, visibleTickets } from '../tickets/filter.ts';

/**
 * 대시보드·보고서의 모든 숫자는 여기서만 계산한다(정의는 DESIGN.md 7장).
 * 지표의 조건은 목록 화면의 검색 조건(TicketFilter) 그대로이므로, 숫자와 근거 목록이 어긋날 수 없다.
 */

export type Reader = Pick<Db, 'select'>;
export type Viewer = Pick<CurrentUser, 'id' | 'role'>;

const LIST_PATH = {
  tickets: '/tickets',
  assets: '/assets',
  ips: '/network/ips',
  subnets: '/network',
  ipDuplicates: '/network/duplicates',
  feedback: '/feedback',
  ai: '/ai-security',
} as const;

export function toMetric(
  name: MetricName,
  value: number | null,
  computedAt: Date,
  filters: object,
  list: keyof typeof LIST_PATH = 'tickets',
): Metric {
  const used = Object.entries(filters).filter(([, v]) => v !== undefined);
  const query = new URLSearchParams(used.map(([k, v]) => [k, String(v)])).toString();
  return {
    metric: name,
    value,
    filters: Object.fromEntries(used),
    computedAt,
    sourceListUrl: LIST_PATH[list] + (query && `?${query}`),
  };
}

const ticketWhere = (user: Viewer, filter: TicketFilter) =>
  and(visibleTickets(user), ticketConditions(filter, user.id));

// ── 건수 ──

export async function countTickets(db: Reader, user: Viewer, filter: TicketFilter) {
  const [row] = await db.select({ n: count() }).from(tickets).where(ticketWhere(user, filter));
  return row?.n ?? 0;
}

const TICKET_GROUP = {
  agent: tickets.assigneeId,
  category: tickets.categoryId,
  department: tickets.requesterDepartmentId,
};
export type GroupBy = keyof typeof TICKET_GROUP;
export type Grouped = Map<number | null, number>;

export async function countTicketsBy(
  db: Reader,
  user: Viewer,
  filter: TicketFilter,
  by: GroupBy,
): Promise<Grouped> {
  const rows = await db
    .select({ id: TICKET_GROUP[by], n: count() })
    .from(tickets)
    .where(ticketWhere(user, filter))
    .groupBy(TICKET_GROUP[by]);
  return new Map(rows.map((r) => [r.id, r.n]));
}

/** 목록 위의 숫자 카드. 상태만 빼고 목록과 같은 조건으로 센다. */
export async function ticketCounts(db: Reader, user: Viewer, filter: TicketFilter) {
  const rows = await db
    .select({ status: tickets.status, n: count() })
    .from(tickets)
    .where(ticketWhere(user, { ...filter, status: undefined }))
    .groupBy(tickets.status);
  const sum = (statuses?: readonly TicketStatus[]) =>
    rows.reduce((n, r) => (!statuses || statuses.includes(r.status) ? n + r.n : n), 0);
  return {
    all: sum(),
    NEW: sum(['NEW']),
    WORKING: sum(WORKING_STATUSES),
    RESOLVED: sum(['RESOLVED']),
    CLOSED: sum(['CLOSED']),
  };
}

/** 서울 날짜별 접수·완료. 없는 날은 0으로 채운다. */
export async function dailyCounts(
  db: Reader,
  user: Viewer,
  base: TicketFilter,
  from: string,
  to: string,
): Promise<DailyCount[]> {
  const countBy = async (column: SQL, filter: TicketFilter) => {
    const rows = await db
      .select({
        day: sql<string>`to_char(${column} AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD')`,
        n: count(),
      })
      .from(tickets)
      .where(ticketWhere(user, filter))
      .groupBy(sql`1`);
    return new Map(rows.map((r) => [r.day, r.n]));
  };
  const received = await countBy(sql`${tickets.createdAt}`, {
    ...base,
    createdFrom: from,
    createdTo: to,
  });
  const completed = await countBy(sql`${tickets.resolvedAt}`, {
    ...base,
    resolvedFrom: from,
    resolvedTo: to,
  });
  const days: DailyCount[] = [];
  for (let at = Date.parse(from); at <= Date.parse(to); at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    days.push({ day, received: received.get(day) ?? 0, completed: completed.get(day) ?? 0 });
  }
  return days;
}

// ── 작업시간 ──

const WORK_GROUP = { ...TICKET_GROUP, agent: workLogs.agentId };

/** 작업 기록 자체의 조건. 요청의 조건(분류·부서 등)은 ticketConditions가 맡는다. */
export const workConditions = (f: TicketFilter) =>
  and(
    f.workedBy ? eq(workLogs.agentId, f.workedBy) : undefined,
    inDays(sql`${workLogs.startedAt}`, f.workedFrom, f.workedTo),
  );

const minutes = sql<number>`coalesce(sum(${workLogs.minutes}), 0)`.mapWith(Number);

export async function workMinutes(db: Reader, user: Viewer, filter: TicketFilter) {
  const [row] = await db
    .select({ n: minutes })
    .from(workLogs)
    .innerJoin(tickets, eq(tickets.id, workLogs.ticketId))
    .where(and(ticketWhere(user, filter), workConditions(filter)));
  return row?.n ?? 0;
}

export async function workMinutesBy(
  db: Reader,
  user: Viewer,
  filter: TicketFilter,
  by: GroupBy,
): Promise<Grouped> {
  const rows = await db
    .select({ id: WORK_GROUP[by], n: minutes })
    .from(workLogs)
    .innerJoin(tickets, eq(tickets.id, workLogs.ticketId))
    .where(and(ticketWhere(user, filter), workConditions(filter)))
    .groupBy(WORK_GROUP[by]);
  return new Map(rows.map((r) => [r.id, r.n]));
}

// ── 동료 피드백 ──

/** 답한 사람별 수. 근거 목록(/feedback)과 같은 조건을 쓴다. */
export async function feedbackAnswersBy(
  db: Reader,
  user: Viewer,
  filter: Omit<FeedbackFilter, 'view'>,
): Promise<Grouped> {
  const rows = await db
    .select({ id: ticketFeedback.askedTo, n: count() })
    .from(ticketFeedback)
    .innerJoin(tickets, eq(tickets.id, ticketFeedback.ticketId))
    .where(feedbackConditions(user, { ...filter, view: 'history' }))
    .groupBy(ticketFeedback.askedTo);
  return new Map(rows.map((r) => [r.id, r.n]));
}

// ── 시간·비율 ──

const percentile = (p: number, end: SQL) =>
  sql<
    number | null
  >`round(percentile_cont(${sql.raw(String(p))}) WITHIN GROUP (ORDER BY extract(epoch FROM ${end} - ${tickets.createdAt}) / 60))`.mapWith(
    Number,
  );

/** 완료한 업무의 접수~해결 경과시간(분). 작업시간과 섞지 않는다. */
export async function leadTimes(db: Reader, user: Viewer, completed: TicketFilter) {
  const end = sql`${tickets.resolvedAt}`;
  const [row] = await db
    .select({ median: percentile(0.5, end), p90: percentile(0.9, end) })
    .from(tickets)
    .where(ticketWhere(user, completed));
  return row ?? { median: null, p90: null };
}

export async function firstResponse(db: Reader, user: Viewer, received: TicketFilter) {
  const [row] = await db
    .select({ median: percentile(0.5, sql`${tickets.firstResponseAt}`) })
    .from(tickets)
    .where(and(ticketWhere(user, received), isNotNull(tickets.firstResponseAt)));
  return row?.median ?? null;
}

/** 완료 중 재오픈된 비율(%, 소수 첫째 자리). 완료가 없으면 null */
export async function reopenRate(db: Reader, user: Viewer, completed: TicketFilter) {
  const total = await countTickets(db, user, completed);
  if (total === 0) return null;
  const reopened = await countTickets(db, user, { ...completed, reopened: true });
  return Math.round((reopened / total) * 1000) / 10;
}

// ── 반복 장애 ──

export const recurringAssets = (db: Reader, user: Viewer, period: TicketFilter) =>
  db
    .select({ id: assets.id, assetTag: assets.assetTag, model: assets.model, n: count() })
    .from(tickets)
    .innerJoin(ticketAssets, eq(ticketAssets.ticketId, tickets.id))
    .innerJoin(assets, eq(assets.id, ticketAssets.assetId))
    .where(ticketWhere(user, period))
    .groupBy(assets.id)
    .having(sql`count(*) >= ${RECURRING_MIN}`)
    .orderBy(desc(count()), assets.assetTag)
    .limit(5);

export const recurringAreas = (db: Reader, user: Viewer, period: TicketFilter) =>
  db
    .select({
      category: { id: categories.id, code: categories.code, name: categories.name },
      departmentId: departments.id,
      departmentName: departments.name,
      n: count(),
    })
    .from(tickets)
    .innerJoin(categories, eq(categories.id, tickets.categoryId))
    .innerJoin(departments, eq(departments.id, tickets.requesterDepartmentId))
    .where(ticketWhere(user, period))
    .groupBy(categories.id, departments.id)
    .having(sql`count(*) >= ${RECURRING_MIN}`)
    .orderBy(desc(count()), categories.id, departments.id)
    .limit(5);

// ── 대장 ──

export async function countAssets(db: Reader, filter: AssetFilter) {
  const [row] = await db.select({ n: count() }).from(assets).where(assetConditions(filter));
  return row?.n ?? 0;
}

/** 서브넷 목록 화면과 같은 값을 더한다. */
export async function ipTotals(db: Reader) {
  const list = await listSubnets(db);
  const sum = (pick: (s: (typeof list)[number]) => number) =>
    list.reduce((total, s) => total + pick(s), 0);
  return {
    byStatus: IP_STATUSES.map((status) => ({ status, n: sum((s) => s.counts[status]) })),
    free: sum((s) => s.free),
  };
}

export const duplicateConditions = ({ from, to }: { from?: string; to?: string }) =>
  and(eq(auditLogs.action, 'IP_DUPLICATE_BLOCKED'), inDays(sql`${auditLogs.createdAt}`, from, to));

export async function countIpDuplicates(db: Reader, period: { from: string; to: string }) {
  const [row] = await db.select({ n: count() }).from(auditLogs).where(duplicateConditions(period));
  return row?.n ?? 0;
}

// ── AI 보안 ──

/** 사용 중인 PC의 지금 상태. 결과가 없는 PC는 NONE이고 정상으로 세지 않는다. */
export async function aiPcMetrics(db: Parameters<typeof listPcs>[0], at: Date) {
  const { counts, unlinked } = await listPcs(db, { page: 1, pageSize: 1 });
  const of = (state: (typeof PC_STATES)[number]) =>
    toMetric('aiPcs', counts[state], at, { view: 'pcs', state }, 'ai');
  return {
    unlinked,
    total: PC_STATES.reduce((n, s) => n + counts[s], 0),
    pcs: {
      DANGER: of('DANGER'),
      UNKNOWN: of('UNKNOWN'),
      CAUTION: of('CAUTION'),
      OK: of('OK'),
      STALE: of('STALE'),
      NONE: of('NONE'),
    },
  };
}

/** 문지기가 실제로 막고 보낸 기록의 수. 많은 까닭부터 */
export async function aiBlockMetrics(db: Reader, at: Date, period: { from: string; to: string }) {
  const rows = await db
    .select({ reason: aiBlocks.reason, n: count() })
    .from(aiBlocks)
    .where(blockConditions(period))
    .groupBy(aiBlocks.reason)
    .orderBy(desc(count()), aiBlocks.reason);
  const of = (n: number, filter: Partial<BlockListQuery> = {}) =>
    toMetric('aiBlocks', n, at, { view: 'blocks', ...period, ...filter }, 'ai');
  return {
    blocks: of(rows.reduce((n, r) => n + r.n, 0)),
    blocksByReason: rows.map((r) => ({ reason: r.reason, count: of(r.n, { reason: r.reason }) })),
  };
}

export async function aiSkillMetric(db: Reader, at: Date, status: 'PENDING' | 'APPROVED') {
  const [row] = await db.select({ n: count() }).from(aiSkills).where(eq(aiSkills.status, status));
  return toMetric('aiSkills', row?.n ?? 0, at, { view: 'skills', status }, 'ai');
}

export async function aiDeviceMetric(db: Reader, at: Date) {
  const [row] = await db.select({ n: count() }).from(aiDevices).where(isNull(aiDevices.revokedAt));
  return toMetric('aiDevices', row?.n ?? 0, at, { view: 'devices' }, 'ai');
}
