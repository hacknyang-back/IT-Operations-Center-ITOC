import { readFileSync } from 'node:fs';
import { type FeedbackListItem, LABELS, type Locale, type Metric, type Report } from '@itoc/shared';
import ExcelJS from 'exceljs';
import { chromium } from 'playwright-core';
import { type CsvValue, toCsv } from '../../lib/csv.ts';
import type { DetailRow } from './report.ts';

/** 화면·xlsx·csv·pdf가 모두 같은 buildReport 결과를 쓴다. 여기서는 모양만 만든다. */
export interface ReportFileInput {
  report: Report;
  details: DetailRow[];
  feedback: FeedbackListItem[];
  locale: Locale;
  isSample: boolean;
}

const KST = 9 * 3_600_000;
const seoul = (date: Date) => new Date(date.getTime() + KST);
const stamp = (date: Date | null) =>
  date ? seoul(date).toISOString().slice(0, 16).replace('T', ' ') : '';

/** 먼저 보는 것(무엇을, 누가, 어떻게, 언제)을 앞에 둔다. */
const DETAIL_COLUMNS = [
  ['ticketNo', 16],
  ['category', 18],
  ['agent', 12],
  ['ticketTitle', 44],
  ['resolution', 50],
  ['createdAt', 17],
  ['resolvedAt', 17],
  ['workMinutes', 13],
  ['status', 12],
  ['priority', 10],
  ['kind', 12],
  ['department', 14],
  ['requester', 12],
] as const;
/** PDF는 종이 폭이 좁아 조치 내용을 뺀다. */
const RESOLUTION = DETAIL_COLUMNS.findIndex(([key]) => key === 'resolution');

const FEEDBACK_COLUMNS = [
  ['ticketNo', 16],
  ['ticketTitle', 44],
  ['askedBy', 12],
  ['answeredBy', 12],
  ['question', 50],
  ['answer', 50],
  ['askedAt', 17],
  ['answeredAt', 17],
] as const;

function labelsFor(locale: Locale) {
  const label = LABELS[locale];
  const category = (code: string, name: string) =>
    (label.category as Record<string, string>)[code] ?? name;
  return { ...label, categoryOf: category };
}

/** 날짜는 쓰는 쪽에서 형식에 맞게 바꾼다. */
function detailCells(d: DetailRow, locale: Locale) {
  const label = labelsFor(locale);
  return [
    d.ticketNo,
    label.categoryOf(d.categoryCode, d.categoryName),
    d.assigneeName,
    d.title,
    d.resolution,
    d.createdAt,
    d.resolvedAt,
    d.minutes,
    label.status[d.status],
    label.priority[d.priority],
    label.kind[d.kind],
    d.departmentName,
    d.requesterName,
  ] as const;
}

const headers = (locale: Locale) => DETAIL_COLUMNS.map(([key]) => LABELS[locale].report[key]);

export const toReportCsv = ({ details, locale }: ReportFileInput) =>
  toCsv([
    headers(locale),
    ...details.map((d) =>
      detailCells(d, locale).map((v): CsvValue => (v instanceof Date ? stamp(v) : v)),
    ),
  ]);

/** 조건 한 줄씩. 전체면 '전체'라고 적어 빠뜨린 것이 아님을 보인다. */
function conditions({ report, locale }: ReportFileInput): [string, string][] {
  const label = labelsFor(locale);
  const t = label.report;
  const { filter, names } = report;
  return [
    [t.period, `${filter.from} ~ ${filter.to}`],
    [t.agent, names.agent ?? t.all],
    [t.department, filter.departmentId === 'none' ? t.noDepartment : (names.department ?? t.all)],
    [
      t.category,
      names.category ? label.categoryOf(names.category.code, names.category.name) : t.all,
    ],
    [t.kind, filter.kind ? label.kind[filter.kind] : t.all],
    [t.computedAt, `${stamp(report.computedAt)} (Asia/Seoul)`],
  ];
}

const notes = ({ report, locale, isSample }: ReportFileInput) =>
  [
    isSample && LABELS[locale].report.sample,
    report.excludesSensitive && LABELS[locale].report.sensitive,
  ].filter((v) => v !== false);

const MINUTES = ['workMinutes', 'leadTime', 'leadTimeP90', 'firstResponse'];

/** 묶음별 표 세 개(담당자·유형·부서) */
function breakdowns({ report, locale }: ReportFileInput) {
  const label = labelsFor(locale);
  const t = label.report;
  type Row = Pick<Report['byAgent'][number], 'received' | 'completed' | 'workMinutes'>;
  const rows = <R extends Row>(list: R[], name: (row: R) => string) =>
    list.map((r) => ({
      name: name(r),
      values: [r.received.value ?? 0, r.completed.value ?? 0, r.workMinutes.value ?? 0],
    }));
  return [
    {
      title: t.byAgent,
      column: t.agent,
      rows: rows(report.byAgent, (r) => r.name ?? t.unassigned),
    },
    {
      title: t.byCategory,
      column: t.category,
      rows: rows(report.byCategory, (r) => label.categoryOf(r.code, r.name)),
    },
    {
      title: t.byDepartment,
      column: t.department,
      rows: rows(report.byDepartment, (r) => r.name ?? t.noDepartment),
    },
  ].map((table) => ({
    ...table,
    total: [0, 1, 2].map((i) => table.rows.reduce((n, r) => n + (r.values[i] ?? 0), 0)),
  }));
}

const checkNames = (locale: Locale) => {
  const t = LABELS[locale].report;
  return {
    agent: t.byAgent,
    category: t.byCategory,
    department: t.byDepartment,
    daily: t.daily,
    detail: t.detail,
  };
};

// ── Excel ──

/** 세 장으로 나눈다: 팀 실적(숫자), 업무 상세, 피드백 상세. */
export async function toReportXlsx(input: ReportFileInput): Promise<Buffer> {
  const { report, details, feedback, locale } = input;
  const label = labelsFor(locale);
  const t = label.report;
  const book = new ExcelJS.Workbook();
  book.creator = 'HackNyang ITOC';
  book.created = report.computedAt;
  const bold = (row: ExcelJS.Row) => {
    row.font = { bold: true };
    row.border = { bottom: { style: 'thin' } };
  };

  // 문자열은 ExcelJS가 항상 문자열 셀로 저장하므로 '='로 시작해도 수식이 되지 않는다.
  const team = book.addWorksheet(t.team, { pageSetup: { orientation: 'landscape' } });
  team.columns = [26, 14, 14, 16, 14, 60].map((width) => ({ width }));
  team.addRow([t.title]).font = { bold: true, size: 16 };
  for (const row of conditions(input)) team.addRow(row);
  for (const note of notes(input)) team.addRow([note]);
  const [agents, ...others] = breakdowns(input);
  if (agents) {
    const answers = report.byAgent.map((r) => r.feedbackAnswers?.value ?? 0);
    team.addRow([]);
    bold(team.addRow([agents.column, t.received, t.completed, t.workMinutes, t.feedbackAnswers]));
    agents.rows.forEach((r, i) => team.addRow([r.name, ...r.values, answers[i]]));
    team.addRow([t.total, ...agents.total, answers.reduce((n, v) => n + v, 0)]).font = {
      bold: true,
    };
  }
  team.addRow([]);
  bold(team.addRow([t.metric, t.value, '', '', '', t.definition]));
  for (const m of Object.values(report.summary)) {
    const unit = MINUTES.includes(m.metric) ? t.minutesUnit : m.metric === 'reopenRate' ? '%' : '';
    const definition = label.metricDefinition[m.metric];
    team.addRow([label.metric[m.metric], m.value ?? '-', unit, '', '', definition]);
  }
  for (const table of others) {
    team.addRow([]);
    bold(team.addRow([table.column, t.received, t.completed, t.workMinutes]));
    for (const r of table.rows) team.addRow([r.name, ...r.values]);
    team.addRow([t.total, ...table.total]).font = { bold: true };
  }
  team.addRow([]);
  bold(team.addRow([t.day, t.received, t.completed]));
  for (const d of report.daily) team.addRow([d.day, d.received, d.completed]);
  team.addRow([]);
  bold(team.addRow([t.checks, t.metric, t.checkSum, t.checkTotal]));
  for (const c of report.checks)
    team.addRow([
      checkNames(locale)[c.by],
      label.metric[c.metric],
      c.sum,
      c.total,
      c.ok ? t.checkOk : t.checkFail,
    ]);

  /** 첫 줄을 고정하고 열마다 거를 수 있는 목록 한 장 */
  const list = (
    name: string,
    columns: readonly (readonly [keyof typeof t, number])[],
    rows: (readonly (string | number | Date | null)[])[],
  ) => {
    const sheet = book.addWorksheet(name, {
      views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });
    sheet.columns = columns.map(([key, width]) => ({
      width,
      ...(key.endsWith('At') && { style: { numFmt: 'yyyy-mm-dd hh:mm' } }),
    }));
    bold(sheet.addRow(columns.map(([key]) => t[key])));
    // Excel 날짜에는 시간대가 없으므로 서울 시각을 그대로 넣는다.
    for (const row of rows) sheet.addRow(row.map((v) => (v instanceof Date ? seoul(v) : v)));
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  };
  list(
    t.work,
    DETAIL_COLUMNS,
    details.map((d) => detailCells(d, locale)),
  );
  list(
    t.feedback,
    FEEDBACK_COLUMNS,
    feedback.map((f) => [
      f.ticketNo,
      f.ticketTitle,
      f.askedByName,
      f.askedToName,
      f.question,
      f.answer,
      f.createdAt,
      f.answeredAt,
    ]),
  );

  return Buffer.from(await book.xlsx.writeBuffer());
}

// ── PDF ──

const PDF_DETAIL_ROWS = 300;

export const escape = (text: string | number) =>
  String(text).replaceAll(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c,
  );

/** 서버에 한글 글꼴이 없어도 깨지지 않도록 디자인 시스템의 글꼴을 문서에 넣는다. */
let font: string | undefined;
export const fontData = () =>
  (font ??= readFileSync(
    new URL(
      '../../../../../packages/hacknyang-design-system/fonts/PretendardVariable.woff2',
      import.meta.url,
    ),
  ).toString('base64'));

const duration = (minutes: number, locale: Locale) => {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60];
  return locale === 'ko' ? `${h}시간 ${m}분` : `${h}h ${m}m`;
};

function metricText(m: Metric, locale: Locale) {
  if (m.value === null) return '-';
  if (MINUTES.includes(m.metric)) return duration(m.value, locale);
  return m.metric === 'reopenRate' ? `${m.value}%` : m.value.toLocaleString('en-US');
}

const table = (head: readonly string[], rows: string[][], numericFrom = 1, foot?: string[]) => {
  const cells = (tag: string, row: readonly string[]) =>
    row.map((c, i) => `<${tag}${i >= numericFrom ? ' class="n"' : ''}>${c}</${tag}>`).join('');
  return `<table><thead><tr>${cells('th', head)}</tr></thead><tbody>${rows
    .map((r) => `<tr>${cells('td', r)}</tr>`)
    .join('')}</tbody>${foot ? `<tfoot><tr>${cells('td', foot)}</tr></tfoot>` : ''}</table>`;
};

export function toReportHtml(input: ReportFileInput): string {
  const { report, details, locale } = input;
  const label = labelsFor(locale);
  const t = label.report;
  const shown = details.slice(0, PDF_DETAIL_ROWS);
  const section = (title: string, body: string) => `<h2>${escape(title)}</h2>${body}`;
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${escape(t.title)}</title><style>
@font-face { font-family: Pretendard; src: url(data:font/woff2;base64,${fontData()}) format('woff2'); font-weight: 45 920; }
* { box-sizing: border-box; }
body { margin: 0; font: 10px/1.5 Pretendard, sans-serif; color: #18181b; }
h1 { margin: 0 0 2mm; font-size: 20px; } h2 { margin: 7mm 0 2mm; font-size: 13px; break-after: avoid; }
.brand { color: #4347d9; font-weight: 700; }
.note { margin: 1mm 0; padding: 1.5mm 3mm; border: 1px solid #d9a441; border-radius: 4px; }
dl { display: grid; grid-template-columns: repeat(3, auto 1fr); gap: 1mm 3mm; margin: 3mm 0; } dt { color: #52525b; } dd { margin: 0; font-weight: 600; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2mm; } .card { padding: 2.5mm 3mm; border: 1px solid #d4d4d8; border-radius: 4px; break-inside: avoid; }
.card b { display: block; font-size: 16px; } .card small { color: #52525b; }
table { width: 100%; border-collapse: collapse; } th, td { padding: 1.2mm 1.5mm; border-bottom: 1px solid #e4e4e7; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
th { color: #52525b; border-bottom-color: #a1a1aa; white-space: nowrap; } tr { break-inside: avoid; } tfoot { display: table-row-group; } tfoot td { font-weight: 700; }
.n { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; } .detail { font-size: 8px; }
</style></head><body>
<p class="brand">HackNyang ITOC</p><h1>${escape(t.title)}</h1>
<dl>${conditions(input)
    .map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`)
    .join('')}</dl>
${notes(input)
  .map((n) => `<p class="note">${escape(n)}</p>`)
  .join('')}
${section(
  t.summary,
  `<div class="cards">${Object.values(report.summary)
    .map(
      (m) =>
        `<div class="card">${escape(label.metric[m.metric])}<b>${escape(metricText(m, locale))}</b><small>${escape(label.metricDefinition[m.metric])}</small></div>`,
    )
    .join('')}</div>`,
)}
${breakdowns(input)
  .map((b) =>
    section(
      b.title,
      table(
        [b.column, t.received, t.completed, label.metric.workMinutes].map(escape),
        b.rows.map((r) => [
          escape(r.name),
          escape(r.values[0] ?? 0),
          escape(r.values[1] ?? 0),
          escape(duration(r.values[2] ?? 0, locale)),
        ]),
        1,
        [
          escape(t.total),
          escape(b.total[0] ?? 0),
          escape(b.total[1] ?? 0),
          escape(duration(b.total[2] ?? 0, locale)),
        ],
      ),
    ),
  )
  .join('')}
${section(
  t.checks,
  table(
    [t.checks, t.metric, t.checkSum, t.checkTotal, t.value].map(escape),
    report.checks.map((c) =>
      [
        checkNames(locale)[c.by],
        label.metric[c.metric],
        c.sum,
        c.total,
        c.ok ? t.checkOk : t.checkFail,
      ].map(escape),
    ),
    2,
  ),
)}
${section(
  `${t.detail} (${details.length})`,
  `${
    details.length > shown.length
      ? `<p class="note">${escape(
          t.more
            .replace('{{shown}}', String(shown.length))
            .replace('{{total}}', String(details.length)),
        )}</p>`
      : ''
  }<div class="detail">${table(
    headers(locale).toSpliced(RESOLUTION, 1).map(escape),
    shown.map((d) =>
      detailCells(d, locale)
        .toSpliced(RESOLUTION, 1)
        .map((v) => escape(v instanceof Date ? stamp(v) : (v ?? ''))),
    ),
    Infinity,
  )}</div>`,
)}
</body></html>`;
}

/** Chromium은 메모리를 많이 쓰므로 한 번에 하나씩만 만든다. */
let queue: Promise<unknown> = Promise.resolve();

export function queuePdf(html: string): Promise<Buffer> {
  const job = queue.then(() => renderPdf(html));
  queue = job.catch(() => undefined);
  return job;
}

export const toReportPdf = (input: ReportFileInput) => queuePdf(toReportHtml(input));

export async function renderPdf(html: string): Promise<Buffer> {
  const browser = await chromium.launch({ chromiumSandbox: true });
  try {
    // 사용자가 입력한 제목이 들어가므로 스크립트와 외부 요청을 모두 막는다.
    const page = await browser.newPage({ javaScriptEnabled: false, offline: true });
    await page.setContent(html, { timeout: 30_000 });
    return await page.pdf({
      format: 'A4',
      printBackground: true,
      margin: { top: '14mm', bottom: '16mm', left: '12mm', right: '12mm' },
      displayHeaderFooter: true,
      headerTemplate: '<span></span>',
      footerTemplate:
        '<div style="width:100%;font-size:8px;text-align:center"><span class="pageNumber"></span> / <span class="totalPages"></span></div>',
    });
  } finally {
    await browser.close();
  }
}
