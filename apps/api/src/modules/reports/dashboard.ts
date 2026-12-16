import {
  addDays,
  ASSET_STATUSES,
  type CurrentUser,
  type Dashboard,
  type MetricName,
  periods,
  RECURRING_DAYS,
  type TicketFilter,
} from '@itoc/shared';
import { eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { categories, users } from '../../db/schema.ts';
import { listTickets } from '../tickets/queries.ts';
import * as m from './metrics.ts';

/** 한 화면의 숫자가 서로 맞도록 같은 시점의 데이터만 읽는다. */
export const atOneMoment = <T>(
  db: Db,
  read: (
    tx: Parameters<Parameters<Db['transaction']>[0]>[0],
    now: Date,
    today: string,
  ) => Promise<T>,
) =>
  db.transaction(
    async (tx) => {
      const { rows } = await tx.execute<{ now: string; today: string }>(
        sql`SELECT now()::text AS now, (now() AT TIME ZONE 'Asia/Seoul')::date::text AS today`,
      );
      const [row] = rows;
      if (!row) throw new Error('DB 시각을 읽지 못했습니다.');
      return read(tx, new Date(row.now), row.today);
    },
    { isolationLevel: 'repeatable read', accessMode: 'read only' },
  );

export function getDashboard(db: Db, user: Pick<CurrentUser, 'id' | 'role'>): Promise<Dashboard> {
  return atOneMoment(db, async (tx, now, today) => {
    const { from: monday } = periods(today).thisWeek;
    const created = { createdFrom: monday, createdTo: today };
    const resolved = { resolvedFrom: monday, resolvedTo: today };
    const worked = { workedFrom: monday, workedTo: today };
    const recent = { createdFrom: addDays(today, 1 - RECURRING_DAYS), createdTo: today };

    const ticketMetric = async (name: MetricName, filter: TicketFilter) =>
      m.toMetric(name, await m.countTickets(tx, user, filter), now, filter);

    const openFilter: TicketFilter = { status: 'OPEN' };
    const overdueFilter: TicketFilter = { overdue: true };
    const [open, overdue, completed, minutes] = [
      await m.countTicketsBy(tx, user, openFilter, 'agent'),
      await m.countTicketsBy(tx, user, overdueFilter, 'agent'),
      await m.countTicketsBy(tx, user, resolved, 'agent'),
      await m.workMinutesBy(tx, user, worked, 'agent'),
    ];
    const staff = await tx
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(users.name);
    // 담당자는 항상, 팀장·관리자는 맡은 일이 있을 때만 보여 준다.
    const agents = staff.filter(
      (u) =>
        u.role === 'AGENT' || [open, overdue, completed, minutes].some((group) => group.get(u.id)),
    );

    const byCategory = await m.countTicketsBy(tx, user, recent, 'category');
    const categoryRows = await tx
      .select({ id: categories.id, code: categories.code, name: categories.name })
      .from(categories);
    const incidents = { ...recent, kind: 'REQUEST' as const };
    const ipTotals = await m.ipTotals(tx);
    const assetMetric = async (name: MetricName, filter: Parameters<typeof m.countAssets>[1]) =>
      m.toMetric(name, await m.countAssets(tx, filter), now, filter, 'assets');
    const assetCounts: Dashboard['assets'] = [];
    for (const status of ASSET_STATUSES)
      assetCounts.push({ status, count: await assetMetric('assets', { status }) });
    const lastWeek = { from: addDays(today, -6), to: today };

    return {
      computedAt: now,
      excludesSensitive: user.role === 'AGENT',
      today,
      weekFrom: monday,
      cards: {
        todayReceived: await ticketMetric('received', { createdFrom: today, createdTo: today }),
        todayCompleted: await ticketMetric('completed', { resolvedFrom: today, resolvedTo: today }),
        weekReceived: await ticketMetric('received', created),
        weekCompleted: await ticketMetric('completed', resolved),
        open: await ticketMetric('open', openFilter),
        overdue: await ticketMetric('overdue', overdueFilter),
        unassigned: await ticketMetric('unassigned', { ...openFilter, assignee: 'none' }),
      },
      agents: agents.map(({ id, name }) => ({
        id,
        name,
        open: m.toMetric('open', open.get(id) ?? 0, now, { ...openFilter, assignee: id }),
        overdue: m.toMetric('overdue', overdue.get(id) ?? 0, now, {
          ...overdueFilter,
          assignee: id,
        }),
        weekCompleted: m.toMetric('completed', completed.get(id) ?? 0, now, {
          ...resolved,
          assignee: id,
        }),
        weekMinutes: m.toMetric('workMinutes', minutes.get(id) ?? 0, now, {
          ...worked,
          workedBy: id,
        }),
      })),
      trend: await m.dailyCounts(tx, user, {}, addDays(today, -13), today),
      categories: categoryRows
        .map((c) => ({
          ...c,
          received: m.toMetric('received', byCategory.get(c.id) ?? 0, now, {
            ...recent,
            categoryId: c.id,
          }),
        }))
        .filter((c) => c.received.value)
        .sort((a, b) => (b.received.value ?? 0) - (a.received.value ?? 0)),
      overdueTickets: (
        await listTickets(tx, user, { ...overdueFilter, page: 1, pageSize: 5, sort: 'due' })
      ).items,
      recurringAssets: (await m.recurringAssets(tx, user, incidents)).map(({ n, ...asset }) => ({
        ...asset,
        count: m.toMetric('recurring', n, now, { ...incidents, assetId: asset.id }),
      })),
      recurringAreas: (await m.recurringAreas(tx, user, incidents)).map(
        ({ n, category, departmentId, departmentName }) => ({
          category,
          departmentName,
          count: m.toMetric('recurring', n, now, {
            ...incidents,
            categoryId: category.id,
            departmentId,
          }),
        }),
      ),
      assets: assetCounts,
      warrantySoon: await assetMetric('warrantySoon', { warrantySoon: true }),
      ips: ipTotals.byStatus.map(({ status, n }) => ({
        status,
        count: m.toMetric('ips', n, now, { status }, 'ips'),
      })),
      ipFree: m.toMetric('ipFree', ipTotals.free, now, {}, 'subnets'),
      ipDuplicates: m.toMetric(
        'ipDuplicates',
        await m.countIpDuplicates(tx, lastWeek),
        now,
        lastWeek,
        'ipDuplicates',
      ),
    };
  });
}
