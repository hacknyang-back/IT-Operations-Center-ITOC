import {
  aiReport,
  dashboard,
  type Metric,
  report,
  reportExport,
  listOf,
  type Report,
  USER_ROLES,
} from '@itoc/shared';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import ExcelJS from 'exceljs';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { buildApp } from '../src/app.ts';
import { resetDatabase } from '../src/db/reset.ts';
import { auditLogs, categories, tickets, users } from '../src/db/schema.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { parseCsv } from '../src/lib/csv.ts';
import { testOwnerUrl } from './db-urls.ts';
import { buildTestApp, sessionHeaders } from './helpers.ts';

/** 숫자를 실제 크기의 예시 데이터로 검산한다. */
let app: ReturnType<typeof buildApp>;
const headers = {} as Record<(typeof USER_ROLES)[number], Record<string, string>>;
let agentId: number;
let today: string;

const daysAgo = (n: number) =>
  new Date(Date.parse(today) - n * 86_400_000).toISOString().slice(0, 10);

beforeAll(async () => {
  await resetDatabase(testOwnerUrl);
  await seedDatabase(testOwnerUrl, { password: 'seed-password-1' });
  app = buildTestApp();
  await app.ready();
  for (const role of USER_ROLES) {
    const [user] = await app.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, role))
      .orderBy(users.id);
    if (!user) throw new Error(`${role} 계정이 없습니다.`);
    headers[role] = await sessionHeaders(app.db, user.id);
    if (role === 'AGENT') agentId = user.id;
  }
  const { rows } = await app.db.execute<{ d: string }>(
    sql`SELECT (now() AT TIME ZONE 'Asia/Seoul')::date::text AS d`,
  );
  today = rows[0]?.d ?? '';
}, 60_000);
afterAll(() => app.close());

const get = (url: string, role: keyof typeof headers = 'LEAD') =>
  app.inject({ url: `/api${url}`, headers: headers[role] });
const send = (method: InjectOptions['method'], url: string, payload: object) =>
  app.inject({ method, url: `/api${url}`, headers: headers.ADMIN, payload });

async function getReport(query: string, role: keyof typeof headers = 'LEAD'): Promise<Report> {
  const res = await get(`/reports?${query}`, role);
  expect(res.statusCode, res.body).toBe(200);
  return report.parse(res.json());
}

function metricsIn(value: unknown): Metric[] {
  if (value === null || typeof value !== 'object' || value instanceof Date) return [];
  if ('sourceListUrl' in value) return [value as Metric];
  return Object.values(value).flatMap(metricsIn);
}

/** 화면이 여는 근거 목록과 같은 조건으로 API를 불러 센다. */
async function sourceCount(m: Metric, role: keyof typeof headers) {
  const [path = '', query = ''] = m.sourceListUrl.split('?');
  const json = async (url: string) => {
    const res = await get(url, role);
    expect(res.statusCode, `${m.sourceListUrl}: ${res.body}`).toBe(200);
    return res.json();
  };
  if (path === '/tickets') return (await json(`/tickets?${query}&pageSize=1`)).total;
  if (path === '/feedback') return (await json(`/feedback?${query}&pageSize=1`)).total;
  if (path === '/assets') return (await json(`/assets?${query}&pageSize=1`)).total;
  if (path === '/network/ips') return (await json(`/ips?${query}&pageSize=1`)).total;
  if (path === '/network/duplicates') return (await json(`/ip-duplicates?${query}`)).length;
  if (path === '/network')
    return (await json('/subnets')).reduce((n: number, s: { free: number }) => n + s.free, 0);
  throw new Error(`모르는 근거 목록: ${m.sourceListUrl}`);
}

const NOT_COUNTS = ['workMinutes', 'leadTime', 'leadTimeP90', 'firstResponse', 'reopenRate'];

async function expectSourcesToMatch(body: unknown, role: keyof typeof headers) {
  const all = metricsIn(body);
  expect(all.length).toBeGreaterThan(10);
  for (const m of all.filter((x) => !NOT_COUNTS.includes(x.metric)))
    expect(await sourceCount(m, role), `${m.metric} ${m.sourceListUrl}`).toBe(m.value);
  // 시간 지표도 근거 목록은 열려야 하고, 값이 있으면 비어 있지 않아야 한다.
  for (const m of all.filter((x) => NOT_COUNTS.includes(x.metric) && x.value))
    expect(await sourceCount(m, role), `${m.metric} ${m.sourceListUrl}`).toBeGreaterThan(0);
}

describe('대시보드', () => {
  it.each(['AGENT', 'ADMIN'] as const)('%s: 모든 숫자가 근거 목록의 건수와 같다', async (role) => {
    const res = await get('/dashboard', role);
    expect(res.statusCode, res.body).toBe(200);
    const body = dashboard.parse(res.json());
    expect(body.excludesSensitive).toBe(role === 'AGENT');
    expect(body.today).toBe(today);
    expect(body.trend).toHaveLength(14);
    expect(body.agents.length).toBeGreaterThanOrEqual(4);
    expect(body.recurringAreas.length).toBeGreaterThan(0);
    await expectSourcesToMatch(body, role);
  });

  it('담당자에게는 배정받지 않은 민감 요청이 집계에서 빠진다', async () => {
    const open = async (role: keyof typeof headers) =>
      dashboard.parse((await get('/dashboard', role)).json()).cards.open.value ?? 0;
    const [other] = await app.db
      .select({ id: tickets.id })
      .from(tickets)
      .where(and(eq(tickets.status, 'IN_PROGRESS'), ne(tickets.assigneeId, agentId)))
      .limit(1);
    await app.db
      .update(tickets)
      .set({ isSensitive: true })
      .where(eq(tickets.id, other?.id ?? 0));
    // 담당자가 볼 수 없는 미완료 요청을 직접 센다.
    const { rows } = await app.db.execute<{ hidden: number }>(sql`
      SELECT count(*)::int AS hidden FROM tickets
      WHERE is_sensitive AND status IN ('NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD')
        AND assignee_id IS DISTINCT FROM ${agentId} AND created_by IS DISTINCT FROM ${agentId}`);
    const hidden = rows[0]?.hidden ?? 0;
    expect(hidden).toBeGreaterThan(0);
    expect(await open('LEAD')).toBe(await open('ADMIN'));
    expect(await open('AGENT')).toBe((await open('ADMIN')) - hidden);
  });

  it('자체 업무와 작업시간, 막힌 중복 IP가 바로 반영된다', async () => {
    const before = dashboard.parse((await get('/dashboard')).json());
    const [category] = await app.db
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.kind, 'INTERNAL'));
    const created = await send('POST', '/tickets/internal', {
      title: '서버실 정기 점검',
      description: '월간 점검',
      categoryId: category?.id,
      priority: 'P3',
      assigneeId: agentId,
    });
    expect(created.statusCode, created.body).toBe(201);
    const [address] = (await get('/ips?pageSize=1')).json().items;
    const blocked = await send('POST', '/ips', { address: address.address, purpose: '중복' });
    expect(blocked.statusCode).toBe(409);

    const after = dashboard.parse((await get('/dashboard')).json());
    const diff = (pick: (d: typeof after) => Metric | undefined) =>
      (pick(after)?.value ?? 0) - (pick(before)?.value ?? 0);
    expect(diff((d) => d.cards.todayReceived)).toBe(1);
    expect(diff((d) => d.cards.open)).toBe(1);
    expect(diff((d) => d.agents.find((a) => a.id === agentId)?.open)).toBe(1);
    expect(diff((d) => d.ipDuplicates)).toBe(1);
  });
});

describe('보고서', () => {
  it('독립 쿼리로 다시 센 값과 같다', async () => {
    const [from, to] = [daysAgo(60), daysAgo(1)];
    const body = await getReport(`from=${from}&to=${to}`);
    // metrics.ts를 거치지 않고 날짜 문자열로 직접 센다.
    const { rows } = await app.db.execute<{
      id: number | null;
      received: number;
      completed: number;
      minutes: number;
    }>(sql`
      SELECT u.id,
        (SELECT count(*)::int FROM tickets t WHERE t.assignee_id IS NOT DISTINCT FROM u.id
          AND to_char(t.created_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') BETWEEN ${from} AND ${to}) AS received,
        (SELECT count(*)::int FROM tickets t WHERE t.assignee_id IS NOT DISTINCT FROM u.id
          AND t.status IN ('RESOLVED', 'CLOSED')
          AND to_char(t.resolved_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') BETWEEN ${from} AND ${to}) AS completed,
        (SELECT coalesce(sum(w.minutes), 0)::int FROM work_logs w WHERE w.agent_id = u.id
          AND to_char(w.started_at AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD') BETWEEN ${from} AND ${to}) AS minutes
      FROM (SELECT id FROM users UNION ALL SELECT NULL) u`);
    expect(rows.reduce((n, r) => n + r.received, 0)).toBe(body.summary.received.value);
    expect(rows.reduce((n, r) => n + r.completed, 0)).toBe(body.summary.completed.value);
    expect(rows.reduce((n, r) => n + r.minutes, 0)).toBe(body.summary.workMinutes.value);
    expect(body.summary.completed.value).toBeGreaterThan(50);
    for (const row of body.byAgent)
      expect(rows.find((r) => r.id === row.id)).toEqual({
        id: row.id,
        received: row.received.value,
        completed: row.completed.value,
        minutes: row.workMinutes.value,
      });
  });

  it('조건을 어떻게 바꿔도 합계가 맞고 근거 목록과 같다', async () => {
    const base = await getReport(`from=${daysAgo(30)}&to=${today}`);
    const category = base.byCategory[0]?.id;
    const department = base.byDepartment[0]?.id;
    for (const extra of [
      '',
      `&agentId=${agentId}`,
      `&categoryId=${category}`,
      `&departmentId=${department}&kind=REQUEST`,
      '&departmentId=none',
      `&agentId=${agentId}&categoryId=${category}&kind=REQUEST`,
    ]) {
      const body = await getReport(`from=${daysAgo(30)}&to=${today}${extra}`);
      expect(
        body.checks.filter((c) => !c.ok),
        extra,
      ).toEqual([]);
      expect(body.checks).toHaveLength(14);
      await expectSourcesToMatch(body, 'LEAD');
    }
  }, 60_000);

  it('담당자는 본인 실적만 볼 수 있다', async () => {
    const period = `from=${daysAgo(30)}&to=${today}`;
    const body = await getReport(period, 'AGENT');
    expect(body.filter.agentId).toBe(agentId);
    expect(body.byAgent.map((a) => a.id)).toEqual([agentId]);
    expect(body.checks.every((c) => c.ok)).toBe(true);
    const other = await get(`/reports?${period}&agentId=${agentId + 1}`, 'AGENT');
    expect(other.statusCode).toBe(403);
    const file = await get(`/reports/export?${period}&format=csv&agentId=${agentId + 1}`, 'AGENT');
    expect(file.statusCode).toBe(403);
  });

  it('잘못된 기간과 없는 조건을 거부한다', async () => {
    for (const query of [
      `from=${today}&to=${daysAgo(1)}`,
      `from=${daysAgo(366)}&to=${today}`,
      `from=2026-13-01&to=${today}`,
      `from=${today}&to=${today}&agentId=999999`,
    ])
      expect((await get(`/reports?${query}`)).statusCode, query).toBe(400);
    expect((await get(`/reports?from=${daysAgo(365)}&to=${today}`)).statusCode).toBe(200);
  });
});

describe('보고서 파일', () => {
  const title = '=HYPERLINK("http://x","열기")<img src=x onerror=alert(1)>';

  beforeAll(async () => {
    const [latest] = await app.db
      .select({ id: tickets.id })
      .from(tickets)
      .orderBy(desc(tickets.createdAt))
      .limit(1);
    await app.db
      .update(tickets)
      .set({ title })
      .where(eq(tickets.id, latest?.id ?? 0));
  });

  const period = () => `from=${daysAgo(13)}&to=${today}`;

  it('xlsx: 화면과 같은 값, 제목은 수식이 아닌 문자열', async () => {
    const body = await getReport(period());
    const res = await get(`/reports/export?${period()}&format=xlsx`);
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(res.rawPayload as unknown as ArrayBuffer);
    expect(book.worksheets.map((s) => s.name)).toEqual(['팀 실적', '업무 상세', '피드백 상세']);
    // 묶음 표 세 개(담당자·유형·부서)의 합계 줄이 모두 화면의 전체와 같다.
    const totals: unknown[][] = [];
    book.getWorksheet('팀 실적')?.eachRow((r) => {
      if (r.getCell(1).value === '합계') totals.push([2, 3, 4, 5].map((n) => r.getCell(n).value));
    });
    const expected = [
      body.summary.received.value,
      body.summary.completed.value,
      body.summary.workMinutes.value,
    ];
    expect(totals.map((r) => r.slice(0, 3))).toEqual([expected, expected, expected]);
    expect(totals[0]?.[3]).toBe(body.summary.feedbackAnswers.value);
    const feedbackSheet = book.getWorksheet('피드백 상세');
    expect(body.feedbackCount).toBe(body.summary.feedbackAnswers.value);
    expect(body.feedbackCount).toBeGreaterThan(0);
    expect(feedbackSheet?.rowCount).toBe(body.feedbackCount + 1);
    const detail = book.getWorksheet('업무 상세');
    expect(detail?.rowCount).toBe(body.detailCount + 1);
    expect([1, 2, 3, 4, 5, 6, 7].map((n) => detail?.getRow(1).getCell(n).value)).toEqual([
      '번호',
      '유형',
      '담당자',
      '제목',
      '조치',
      '접수 시각',
      '해결 시각',
    ]);
    // 날짜는 글자가 아니라 날짜로 들어가야 기간으로 거를 수 있다.
    expect(detail?.getRow(2).getCell(6).type).toBe(ExcelJS.ValueType.Date);
    expect(detail?.autoFilter).toBeTruthy();
    const cells = detail?.getColumn(4);
    let found: ExcelJS.Cell | undefined;
    cells?.eachCell((cell) => {
      if (cell.value === title) found = cell;
    });
    expect(found?.type).toBe(ExcelJS.ValueType.String);
  });

  it('csv: 상세 행 수가 같고 수식으로 시작하는 제목을 막는다', async () => {
    const body = await getReport(period());
    const res = await get(`/reports/export?${period()}&format=csv`);
    const rows = parseCsv(res.body);
    expect(rows).toHaveLength(body.detailCount + 1);
    expect(rows.some((r) => r.cells[3] === `'${title}`)).toBe(true);
  });

  it('pdf를 만들고 출력 이력과 감사 기록을 남긴다', async () => {
    const res = await get(`/reports/export?${period()}&format=pdf`);
    expect(res.statusCode, res.body.slice(0, 300)).toBe(200);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    const history = listOf(reportExport).parse((await get('/reports/exports')).json());
    expect(history.total).toBe(3);
    expect(history.items[0]).toMatchObject({ format: 'pdf', params: { to: today } });
    expect(history.items[0]?.checksum).toMatch(/^[\da-f]{64}$/);
    const [log] = await app.db
      .select()
      .from(auditLogs)
      .where(
        and(
          eq(auditLogs.action, 'REPORT_EXPORT'),
          eq(auditLogs.entityId, String(history.items[0]?.id)),
        ),
      );
    expect(log?.after).toMatchObject({ format: 'pdf', checksum: history.items[0]?.checksum });
    // 담당자에게는 다른 사람의 출력 이력이 보이지 않는다.
    expect((await get('/reports/exports', 'AGENT')).json().total).toBe(0);
  }, 60_000);

  it('대표용 AI 보안 한 장: 결과 없는 PC를 정상으로 세지 않고, 숫자와 근거 목록이 같다', async () => {
    const res = await get(`/reports/ai-security?from=${daysAgo(6)}&to=${today}`);
    expect(res.statusCode, res.body).toBe(200);
    const page = aiReport.parse(res.json());
    // 예시 데이터에는 점검 결과가 없다.
    expect(page.pcTotal).toBeGreaterThan(0);
    expect(page.pcs.NONE.value).toBe(page.pcTotal);
    expect(page.pcs.OK.value).toBe(0);
    expect(page.blocks.value).toBe(0);
    const [path, query] = page.pcs.NONE.sourceListUrl.split('?');
    expect(path).toBe('/ai-security');
    const list = await get(`/ai/pcs?${query}`);
    expect(list.json().total).toBe(page.pcTotal);

    const pdf = await get(`/reports/ai-security/export?from=${daysAgo(6)}&to=${today}`);
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    // 한 장이어야 한다.
    expect(pdf.rawPayload.toString('latin1').match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    const history = listOf(reportExport).parse((await get('/reports/exports')).json());
    expect(history.items[0]?.params).toMatchObject({ view: 'ai', to: today });
    expect((await get(`/reports/ai-security?from=${today}&to=${daysAgo(6)}`)).statusCode).toBe(400);
  }, 60_000);
});
