import { type CurrentUser, OPEN_STATUSES, type TicketFilter, WORKING_STATUSES } from '@itoc/shared';
import { and, eq, gt, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm';
import {
  type aiBlocks,
  ticketAssets,
  type ticketFeedback,
  tickets,
  workLogs,
} from '../../db/schema.ts';

/**
 * 이 IT팀 사용자가 볼 수 있는 요청. 목록·상세·첨부·집계가 모두 이 조건을 쓴다.
 * 담당자는 민감 요청을 배정받았을 때만(직접 등록한 것은 담당자가 정해질 때까지도) 보고 나머지는 모두 본다.
 * 팀장·관리자는 전부.
 * 로그인하지 않은 요청자의 범위는 modules/intake/access.ts가 정한다.
 */
export function visibleTickets(user: Pick<CurrentUser, 'id' | 'role'>): SQL | undefined {
  if (user.role === 'AGENT') {
    return or(
      eq(tickets.isSensitive, false),
      eq(tickets.assigneeId, user.id),
      and(eq(tickets.createdBy, user.id), isNull(tickets.assigneeId)),
    );
  }
  return undefined;
}

export const isOpenTicket = () => inArray(tickets.status, [...OPEN_STATUSES]);
export const isOverdue = () => and(isOpenTicket(), lt(tickets.dueAt, sql`now()`));

/** 서울 날짜 구간. to는 그날 끝까지 포함한다. */
export const inDays = (
  column:
    SQL | typeof tickets.createdAt | typeof ticketFeedback.answeredAt | typeof aiBlocks.receivedAt,
  from?: string,
  to?: string,
) =>
  and(
    from ? sql`${column} >= (${from}::date)::timestamp AT TIME ZONE 'Asia/Seoul'` : undefined,
    to ? sql`${column} < (${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Seoul'` : undefined,
  );

export const likePattern = (q: string) => `%${q.replaceAll(/[\\%_]/g, '\\$&')}%`;

export function ticketConditions(f: TicketFilter, me: number): SQL | undefined {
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
    f.status === 'OPEN'
      ? isOpenTicket()
      : f.status === 'WORKING'
        ? inArray(tickets.status, [...WORKING_STATUSES])
        : f.status && eq(tickets.status, f.status),
    f.priority && eq(tickets.priority, f.priority),
    f.categoryId ? eq(tickets.categoryId, f.categoryId) : undefined,
    f.departmentId === 'none'
      ? isNull(tickets.requesterDepartmentId)
      : f.departmentId
        ? eq(tickets.requesterDepartmentId, f.departmentId)
        : undefined,
    f.assignee === 'none' ? isNull(tickets.assigneeId) : undefined,
    f.assignee && f.assignee !== 'none'
      ? eq(tickets.assigneeId, f.assignee === 'me' ? me : f.assignee)
      : undefined,
    f.requester ? eq(tickets.requesterId, f.requester) : undefined,
    f.unlinked ? and(eq(tickets.kind, 'REQUEST'), isNull(tickets.requesterId)) : undefined,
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
