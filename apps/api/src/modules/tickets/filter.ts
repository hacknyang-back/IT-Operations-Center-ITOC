import { type CurrentUser, OPEN_STATUSES, type TicketFilter } from '@itoc/shared';
import { and, eq, gt, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import { ticketAssets, tickets, workLogs } from '../../db/schema.ts';

/**
 * 이 사용자가 볼 수 있는 요청. 목록·상세·첨부·집계가 모두 이 조건을 쓴다.
 * 직원은 본인 요청만, 담당자는 본인과 관련 없는 민감 요청을 뺀 전부, 팀장·관리자는 전부.
 */
export function visibleTickets(user: Pick<CurrentUser, 'id' | 'role'>): SQL | undefined {
  const mine = eq(tickets.requesterId, user.id);
  if (user.role === 'EMPLOYEE') return mine;
  if (user.role === 'AGENT') {
    return or(
      eq(tickets.isSensitive, false),
      eq(tickets.assigneeId, user.id),
      eq(tickets.createdBy, user.id),
      mine,
    );
  }
  return undefined;
}

export const isOpenTicket = () => inArray(tickets.status, [...OPEN_STATUSES]);
export const isOverdue = () => and(isOpenTicket(), lt(tickets.dueAt, sql`now()`));

/** 서울 날짜 구간. to는 그날 끝까지 포함한다. */
export const inDays = (column: SQL | typeof tickets.createdAt, from?: string, to?: string) =>
  and(
    from ? sql`${column} >= (${from}::date)::timestamp AT TIME ZONE 'Asia/Seoul'` : undefined,
    to ? sql`${column} < (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul'` : undefined,
  );

export const likePattern = (q: string) => `%${q.replaceAll(/[\\%_]/g, '\\$&')}%`;

export function ticketConditions(f: TicketFilter, me: number): SQL | undefined {
  const person = (value: number | 'me') => (value === 'me' ? me : value);
  const worked =
    f.workedFrom || f.workedTo || f.workedBy
      ? sql`EXISTS (SELECT 1 FROM ${workLogs} WHERE ${and(
          eq(workLogs.ticketId, tickets.id),
          f.workedBy ? eq(workLogs.agentId, f.workedBy) : undefined,
          inDays(sql`${workLogs.startedAt}`, f.workedFrom, f.workedTo),
        )})`
      : undefined;
  return and(
    f.q
      ? or(
          sql`(${tickets.title} || ' ' || ${tickets.description}) ILIKE ${likePattern(f.q)}`,
          sql`${tickets.ticketNo} ILIKE ${likePattern(f.q)}`,
        )
      : undefined,
    f.kind && eq(tickets.kind, f.kind),
    f.status && (f.status === 'OPEN' ? isOpenTicket() : eq(tickets.status, f.status)),
    f.priority && eq(tickets.priority, f.priority),
    f.categoryId ? eq(tickets.categoryId, f.categoryId) : undefined,
    f.departmentId ? eq(tickets.requesterDepartmentId, f.departmentId) : undefined,
    f.assignee === 'none' ? isNull(tickets.assigneeId) : undefined,
    f.assignee && f.assignee !== 'none' ? eq(tickets.assigneeId, person(f.assignee)) : undefined,
    f.requester ? eq(tickets.requesterId, person(f.requester)) : undefined,
    f.assetId
      ? sql`EXISTS (SELECT 1 FROM ${ticketAssets} WHERE ${ticketAssets.ticketId} = ${tickets.id} AND ${ticketAssets.assetId} = ${f.assetId})`
      : undefined,
    f.overdue ? isOverdue() : undefined,
    f.reopened ? gt(tickets.reopenCount, 0) : undefined,
    inDays(tickets.createdAt, f.createdFrom, f.createdTo),
    inDays(sql`${tickets.resolvedAt}`, f.resolvedFrom, f.resolvedTo),
    worked,
  );
}
