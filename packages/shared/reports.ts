import { z } from 'zod';
import { BLOCK_REASONS, PC_STATES } from './ai.ts';
import { day, id, timestamp } from './common.ts';
import { ASSET_STATUSES, IP_STATUSES, REPORT_FORMATS, TICKET_KINDS } from './enums.ts';
import { ticketListItem } from './tickets.ts';

/** 지표 이름. 정의 문장은 labels의 metricDefinition, 계산은 api의 reports/metrics.ts에 있다. */
export const METRICS = [
  'received',
  'completed',
  'open',
  'overdue',
  'unassigned',
  'workMinutes',
  'leadTime',
  'leadTimeP90',
  'firstResponse',
  'reopenRate',
  'recurring',
  'assets',
  'warrantySoon',
  'ips',
  'ipFree',
  'ipDuplicates',
  'feedbackAnswers',
  'aiPcs',
  'aiBlocks',
  'aiSkills',
  'aiDevices',
] as const;
export type MetricName = (typeof METRICS)[number];

/** 숫자 하나와 그 출처. sourceListUrl을 열면 같은 조건의 근거 목록이 나온다. */
export const metric = z.object({
  metric: z.enum(METRICS),
  /** 대상이 없어 계산할 수 없으면 null(0과 구분) */
  value: z.number().nullable(),
  filters: z.record(z.string(), z.unknown()),
  computedAt: timestamp,
  sourceListUrl: z.string(),
});
export type Metric = z.infer<typeof metric>;

const dailyCount = z.object({ day: z.string(), received: z.int(), completed: z.int() });
export type DailyCount = z.infer<typeof dailyCount>;

/** 담당자에게는 볼 수 없는 민감 요청을 뺀 수치임을 화면에 알린다. */
const scope = { computedAt: timestamp, excludesSensitive: z.boolean() };

const categoryRef = { id: z.int(), code: z.string(), name: z.string() };

export const dashboard = z.object({
  ...scope,
  today: z.string(),
  weekFrom: z.string(),
  cards: z.object({
    todayReceived: metric,
    todayCompleted: metric,
    weekReceived: metric,
    weekCompleted: metric,
    open: metric,
    overdue: metric,
    unassigned: metric,
  }),
  agents: z.array(
    z.object({
      id: z.int(),
      name: z.string(),
      open: metric,
      overdue: metric,
      weekCompleted: metric,
      weekMinutes: metric,
    }),
  ),
  /** 최근 14일 */
  trend: z.array(dailyCount),
  /** 최근 30일 접수 */
  categories: z.array(z.object({ ...categoryRef, received: metric })),
  overdueTickets: z.array(ticketListItem),
  /** 30일 안에 같은 장비 또는 같은 분류+부서에서 3건 이상. 많은 순 5개씩 */
  recurringAssets: z.array(
    z.object({ id: z.int(), assetTag: z.string(), model: z.string(), count: metric }),
  ),
  recurringAreas: z.array(
    z.object({ category: z.object(categoryRef), departmentName: z.string(), count: metric }),
  ),
  assets: z.array(z.object({ status: z.enum(ASSET_STATUSES), count: metric })),
  warrantySoon: metric,
  ips: z.array(z.object({ status: z.enum(IP_STATUSES), count: metric })),
  ipFree: metric,
  /** 최근 7일 */
  ipDuplicates: metric,
});
export type Dashboard = z.infer<typeof dashboard>;

export const RECURRING_DAYS = 30;
export const RECURRING_MIN = 3;

// ── 보고서 ──

export const REPORT_MAX_DAYS = 366;
export const reportFilter = z.object({
  from: day,
  to: day,
  agentId: id.optional(),
  departmentId: z.union([z.literal('none'), id]).optional(),
  categoryId: id.optional(),
  kind: z.enum(TICKET_KINDS).optional(),
});
export type ReportFilter = z.infer<typeof reportFilter>;
const validPeriod = ({ from, to }: ReportFilter) =>
  from <= to && (Date.parse(to) - Date.parse(from)) / 86_400_000 < REPORT_MAX_DAYS;
export const reportQuery = reportFilter.refine(validPeriod);
export const reportExportQuery = reportFilter
  .extend({ format: z.enum(REPORT_FORMATS) })
  .refine(validPeriod);

const breakdown = { received: metric, completed: metric, workMinutes: metric };

export const report = z.object({
  ...scope,
  filter: reportFilter,
  /** 조건으로 고른 담당자·부서·분류의 이름 */
  names: z.object({
    agent: z.string().nullable(),
    department: z.string().nullable(),
    category: z.object({ code: z.string(), name: z.string() }).nullable(),
  }),
  summary: z.object({
    received: metric,
    completed: metric,
    workMinutes: metric,
    leadTime: metric,
    leadTimeP90: metric,
    firstResponse: metric,
    reopenRate: metric,
    feedbackAnswers: metric,
    /** 기간과 상관없는 지금 값. 기간 지표와 더하지 않는다. */
    open: metric,
    overdue: metric,
  }),
  /** id가 null이면 미배정 */
  byAgent: z.array(
    z.object({
      id: z.int().nullable(),
      name: z.string().nullable(),
      ...breakdown,
      /** 동료의 부탁에 답한 수. 완료 건수와 더하지 않는다. 미배정 줄에는 없다. */
      feedbackAnswers: metric.nullable(),
    }),
  ),
  byCategory: z.array(z.object({ ...categoryRef, ...breakdown })),
  /** id가 null이면 부서 정보가 없는 업무(자체 업무 등) */
  byDepartment: z.array(
    z.object({ id: z.int().nullable(), name: z.string().nullable(), ...breakdown }),
  ),
  daily: z.array(dailyCount),
  /** 기간에 접수·완료·작업한 업무 수(파일의 상세 행 수) */
  detailCount: z.int(),
  feedbackCount: z.int(),
  /** 나눠 센 합계가 따로 구한 전체와 같은지 */
  checks: z.array(
    z.object({
      by: z.enum(['agent', 'category', 'department', 'daily', 'detail']),
      metric: z.enum(['received', 'completed', 'workMinutes']),
      total: z.int(),
      sum: z.int(),
      ok: z.boolean(),
    }),
  ),
});
export type Report = z.infer<typeof report>;

/** 보고서의 갈래. 없으면 업무 보고서다. */
export const REPORT_VIEWS = ['ai'] as const;

/** 대표에게 주는 "AI 보안" 한 장. 기간은 막은 기록과 요청에만 걸리고 나머지는 지금 값이다. */
export const aiReportQuery = z.object({ from: day, to: day }).refine(validPeriod);
export const aiReport = z.object({
  from: day,
  to: day,
  computedAt: timestamp,
  excludesSensitive: z.boolean(),
  pcTotal: z.int(),
  /** 어느 PC인지 확인하지 못해 PC 상태에 넣지 못한 결과의 수 */
  unlinked: z.int(),
  /** 지금 PC 상태. 모두 더하면 pcTotal이다. */
  pcs: z.record(z.enum(PC_STATES), metric),
  blocks: metric,
  blocksByReason: z.array(z.object({ reason: z.enum(BLOCK_REASONS), count: metric })),
  tickets: metric,
  ticketsOpen: metric,
  skillsPending: metric,
  skillsApproved: metric,
  devices: metric,
});
export type AiReport = z.infer<typeof aiReport>;

export const reportExport = z.object({
  id: z.int(),
  createdAt: timestamp,
  requestedByName: z.string(),
  format: z.enum(REPORT_FORMATS),
  params: reportFilter.extend({ view: z.enum(REPORT_VIEWS).optional() }),
  rowCount: z.int().nullable(),
  checksum: z.string().nullable(),
});

/** 막힌 중복 IP·MAC 등록 시도 */
export const ipDuplicatesQuery = z.object({ from: day.optional(), to: day.optional() });
export const ipDuplicate = z.object({
  id: z.int(),
  createdAt: timestamp,
  actorName: z.string().nullable(),
  address: z.string(),
  macAddress: z.string().nullable(),
  reason: z.enum(['IP_TAKEN', 'MAC_TAKEN']),
});

// ── 기간 ──

/** YYYY-MM-DD에 날짜를 더한다. */
export const addDays = (day: string, n: number) =>
  new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

export type Preset = 'today' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth';

/** 일·주(월요일 시작)·월 단위 기간 */
export function periods(today: string): Record<Preset, { from: string; to: string }> {
  const monday = addDays(today, -((new Date(today).getUTCDay() + 6) % 7));
  const firstDay = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(firstDay, -1);
  return {
    today: { from: today, to: today },
    thisWeek: { from: monday, to: today },
    lastWeek: { from: addDays(monday, -7), to: addDays(monday, -1) },
    thisMonth: { from: firstDay, to: today },
    lastMonth: { from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd },
  };
}
