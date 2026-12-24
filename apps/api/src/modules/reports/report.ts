import type {
  CurrentUser,
  FeedbackListItem,
  Report,
  ReportFilter,
  TicketFilter,
} from '@itoc/shared';
import { and, eq, or, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Db } from '../../db/client.ts';
import { categories, departments, tickets, users, workLogs } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { listFeedback } from '../tickets/feedback.ts';
import { ticketConditions, visibleTickets } from '../tickets/filter.ts';
import { requesterDepartment } from '../tickets/queries.ts';
import { atOneMoment } from './dashboard.ts';
import * as m from './metrics.ts';

export interface DetailRow {
  ticketNo: string;
  title: string;
  kind: 'REQUEST' | 'INTERNAL';
  categoryCode: string;
  categoryName: string;
  departmentName: string | null;
  requesterName: string | null;
  assigneeName: string | null;
  status: (typeof tickets.$inferSelect)['status'];
  priority: (typeof tickets.$inferSelect)['priority'];
  createdAt: Date;
  resolvedAt: Date | null;
  resolution: string | null;
  minutes: number;
}

type User = Pick<CurrentUser, 'id' | 'role'>;

const sumOf = (group: m.Grouped) => [...group.values()].reduce((a, b) => a + b, 0);

/** 담당자는 본인 실적만 볼 수 있다. */
export function ownScope(user: User, filter: ReportFilter): ReportFilter {
  if (user.role !== 'AGENT') return filter;
  if (filter.agentId && filter.agentId !== user.id) throw new AppError('FORBIDDEN');
  return { ...filter, agentId: user.id };
}

export function buildReport(
  db: Db,
  user: User,
  requested: ReportFilter,
): Promise<{ report: Report; details: DetailRow[]; feedback: FeedbackListItem[] }> {
  const filter = ownScope(user, requested);
  const { from, to, agentId, departmentId, categoryId, kind } = filter;
  const base: TicketFilter = { departmentId, categoryId, kind };
  const assigned: TicketFilter = { ...base, assignee: agentId };
  const received = { ...assigned, createdFrom: from, createdTo: to };
  const completed = { ...assigned, resolvedFrom: from, resolvedTo: to };
  const answered = { ...base, answeredBy: agentId, answeredFrom: from, answeredTo: to };
  const worked = { ...base, workedBy: agentId, workedFrom: from, workedTo: to };

  return atOneMoment(db, async (tx, now) => {
    const people = await tx
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users);
    const categoryRows = await tx
      .select({ id: categories.id, code: categories.code, name: categories.name })
      .from(categories)
      .orderBy(categories.kind, categories.sortOrder);
    const departmentRows = await tx
      .select({ id: departments.id, name: departments.name })
      .from(departments)
      .orderBy(departments.name);
    const nameOf = (rows: { id: number; name: string }[], id?: number) => {
      if (id === undefined) return null;
      const row = rows.find((r) => r.id === id);
      if (!row) throw new AppError('INVALID_REFERENCE');
      return row.name;
    };
    const category = categoryRows.find((c) => c.id === categoryId);
    const names = {
      agent: nameOf(people, agentId),
      department: departmentId === 'none' ? null : nameOf(departmentRows, departmentId),
      category: nameOf(categoryRows, categoryId) === null ? null : (category ?? null),
    };

    const totals = {
      received: await m.countTickets(tx, user, received),
      completed: await m.countTickets(tx, user, completed),
      workMinutes: await m.workMinutes(tx, user, worked),
    };
    const lead = await m.leadTimes(tx, user, completed);
    const open: TicketFilter = { ...assigned, status: 'OPEN' };
    const overdue: TicketFilter = { ...assigned, overdue: true };

    const groups = async (by: m.GroupBy) => ({
      received: await m.countTicketsBy(tx, user, received, by),
      completed: await m.countTicketsBy(tx, user, completed, by),
      workMinutes: await m.workMinutesBy(tx, user, worked, by),
    });
    const agentGroup = await groups('agent');
    const categoryGroup = await groups('category');
    const departmentGroup = await groups('department');

    /** 묶음 하나의 세 숫자. 근거 목록은 그 묶음의 조건을 더한 것이다. */
    const cells = (
      group: typeof agentGroup,
      id: number | null,
      own: TicketFilter,
      ownWork = own,
    ) => ({
      received: m.toMetric('received', group.received.get(id) ?? 0, now, { ...received, ...own }),
      completed: m.toMetric('completed', group.completed.get(id) ?? 0, now, {
        ...completed,
        ...own,
      }),
      workMinutes: m.toMetric('workMinutes', group.workMinutes.get(id) ?? 0, now, {
        ...worked,
        ...ownWork,
      }),
    });
    const has = (group: typeof agentGroup, id: number | null) =>
      Object.values(group).some((g) => g.get(id));

    // 사람마다 따로 세고 완료 건수에는 더하지 않는다. 한 건을 두 사람의 실적으로 세지 않기 위해서다.
    const answersBy = await m.feedbackAnswersBy(tx, user, answered);
    const answers = (value: number, own = {}) =>
      m.toMetric('feedbackAnswers', value, now, { ...answered, ...own }, 'feedback');
    const { items: feedback } = await listFeedback(tx, user, {
      ...answered,
      view: 'history',
      page: 1,
      pageSize: 100_000,
    });

    const daily = await m.dailyCounts(tx, user, assigned, from, to);

    const assignee = alias(users, 'assignee');
    const inPeriod = tx
      .select({
        ticketId: workLogs.ticketId,
        n: sql<number>`sum(${workLogs.minutes})`.mapWith(Number).as('n'),
      })
      .from(workLogs)
      .where(m.workConditions(worked))
      .groupBy(workLogs.ticketId)
      .as('in_period');
    // 작업만 한 업무는 담당자가 달라도 포함된다.
    const details = await tx
      .select({
        ticketNo: tickets.ticketNo,
        title: tickets.title,
        kind: tickets.kind,
        categoryCode: categories.code,
        categoryName: categories.name,
        departmentName: requesterDepartment,
        requesterName: tickets.requesterName,
        assigneeName: assignee.name,
        status: tickets.status,
        priority: tickets.priority,
        createdAt: tickets.createdAt,
        resolvedAt: tickets.resolvedAt,
        resolution: tickets.resolutionSummary,
        minutes: sql<number>`coalesce(${inPeriod.n}, 0)`.mapWith(Number),
        isReceived: sql<boolean>`${ticketConditions(received, user.id)}`,
        isCompleted: sql<boolean>`coalesce(${ticketConditions(completed, user.id)}, false)`,
      })
      .from(tickets)
      .innerJoin(categories, eq(categories.id, tickets.categoryId))
      .leftJoin(departments, eq(departments.id, tickets.requesterDepartmentId))
      .leftJoin(assignee, eq(assignee.id, tickets.assigneeId))
      .leftJoin(inPeriod, eq(inPeriod.ticketId, tickets.id))
      .where(
        and(
          visibleTickets(user),
          or(
            ticketConditions(received, user.id),
            ticketConditions(completed, user.id),
            ticketConditions(worked, user.id),
          ),
        ),
      )
      .orderBy(tickets.createdAt, tickets.id);

    const checks: Report['checks'] = [];
    const check = (
      by: Report['checks'][number]['by'],
      metric: Report['checks'][number]['metric'],
      sum: number,
    ) => checks.push({ by, metric, total: totals[metric], sum, ok: totals[metric] === sum });
    for (const [by, group] of [
      ['agent', agentGroup],
      ['category', categoryGroup],
      ['department', departmentGroup],
    ] as const)
      for (const metric of ['received', 'completed', 'workMinutes'] as const)
        check(by, metric, sumOf(group[metric]));
    check(
      'daily',
      'received',
      daily.reduce((n, d) => n + d.received, 0),
    );
    check(
      'daily',
      'completed',
      daily.reduce((n, d) => n + d.completed, 0),
    );
    check('detail', 'received', details.filter((d) => d.isReceived).length);
    check('detail', 'completed', details.filter((d) => d.isCompleted).length);
    check(
      'detail',
      'workMinutes',
      details.reduce((n, d) => n + d.minutes, 0),
    );

    const report: Report = {
      computedAt: now,
      excludesSensitive: user.role === 'AGENT',
      filter,
      names,
      summary: {
        received: m.toMetric('received', totals.received, now, received),
        completed: m.toMetric('completed', totals.completed, now, completed),
        workMinutes: m.toMetric('workMinutes', totals.workMinutes, now, worked),
        leadTime: m.toMetric('leadTime', lead.median, now, completed),
        leadTimeP90: m.toMetric('leadTimeP90', lead.p90, now, completed),
        firstResponse: m.toMetric(
          'firstResponse',
          await m.firstResponse(tx, user, received),
          now,
          received,
        ),
        reopenRate: m.toMetric('reopenRate', await m.reopenRate(tx, user, completed), now, {
          ...completed,
          reopened: true,
        }),
        feedbackAnswers: answers(sumOf(answersBy)),
        open: m.toMetric('open', await m.countTickets(tx, user, open), now, open),
        overdue: m.toMetric('overdue', await m.countTickets(tx, user, overdue), now, overdue),
      },
      byAgent: [
        ...people
          .filter((u) =>
            agentId
              ? u.id === agentId
              : u.role === 'AGENT' || has(agentGroup, u.id) || answersBy.has(u.id),
          )
          .sort((a, b) => a.name.localeCompare(b.name, 'ko'))
          .map(({ id, name }) => ({
            id,
            name,
            ...cells(agentGroup, id, { assignee: id }, { workedBy: id }),
            feedbackAnswers: answers(answersBy.get(id) ?? 0, { answeredBy: id }),
          })),
        ...(has(agentGroup, null)
          ? [
              {
                id: null,
                name: null,
                ...cells(agentGroup, null, { assignee: 'none' }, {}),
                feedbackAnswers: null,
              },
            ]
          : []),
      ],
      byCategory: categoryRows
        .filter((c) => has(categoryGroup, c.id))
        .map((c) => ({ ...c, ...cells(categoryGroup, c.id, { categoryId: c.id }) })),
      byDepartment: [
        ...departmentRows
          .filter((d) => has(departmentGroup, d.id))
          .map((d) => ({ ...d, ...cells(departmentGroup, d.id, { departmentId: d.id }) })),
        ...(has(departmentGroup, null)
          ? [{ id: null, name: null, ...cells(departmentGroup, null, { departmentId: 'none' }) }]
          : []),
      ],
      daily,
      detailCount: details.length,
      feedbackCount: feedback.length,
      checks,
    };
    return { report, details, feedback };
  });
}
