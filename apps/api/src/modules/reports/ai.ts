import {
  type AiReport,
  type CurrentUser,
  LABELS,
  type Locale,
  type Metric,
  type TicketFilter,
} from '@itoc/shared';
import { eq } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { categories } from '../../db/schema.ts';
import { atOneMoment } from './dashboard.ts';
import { escape, fontData } from './files.ts';
import * as m from './metrics.ts';

/** 대표에게 주는 "AI 보안" 한 장. 숫자는 모두 metrics.ts가 센다. */
export function buildAiReport(
  db: Db,
  user: Pick<CurrentUser, 'id' | 'role'>,
  period: { from: string; to: string },
): Promise<AiReport> {
  return atOneMoment(db, async (tx, at) => {
    const [category] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(eq(categories.code, 'AI_SECURITY'));
    if (!category) throw new Error('AI_SECURITY 유형이 없습니다.');
    const received: TicketFilter = {
      categoryId: category.id,
      createdFrom: period.from,
      createdTo: period.to,
    };
    const open: TicketFilter = { categoryId: category.id, status: 'OPEN' };
    const { total, pcs, unlinked } = await m.aiPcMetrics(tx, at);
    return {
      ...period,
      computedAt: at,
      excludesSensitive: user.role === 'AGENT',
      pcTotal: total,
      unlinked,
      pcs,
      ...(await m.aiBlockMetrics(tx, at, period)),
      tickets: m.toMetric('received', await m.countTickets(tx, user, received), at, received),
      ticketsOpen: m.toMetric('open', await m.countTickets(tx, user, open), at, open),
      skillsPending: await m.aiSkillMetric(tx, at, 'PENDING'),
      skillsApproved: await m.aiSkillMetric(tx, at, 'APPROVED'),
      devices: await m.aiDeviceMetric(tx, at),
    };
  });
}

const PC_ORDER = ['DANGER', 'UNKNOWN', 'CAUTION', 'OK', 'STALE', 'NONE'] as const;

export function toAiReportHtml(report: AiReport, locale: Locale, isSample: boolean): string {
  const label = LABELS[locale];
  const t = label.aiReport;
  const n = (x: Metric) => (x.value ?? 0).toLocaleString('en-US');
  const checked = report.pcTotal - (report.pcs.NONE.value ?? 0) - (report.pcs.STALE.value ?? 0);
  const fill = (text: string, values: Record<string, string | number>) =>
    text.replaceAll(/{{(\w+)}}/g, (_, k: string) => String(values[k] ?? ''));
  const card = (title: string, value: string, note: string) =>
    `<div class="card">${escape(title)}<b>${escape(value)}</b><small>${escape(note)}</small></div>`;
  const time = new Date(report.computedAt.getTime() + 9 * 3_600_000).toISOString().slice(0, 16);
  return `<!doctype html><html lang="${locale}"><head><meta charset="utf-8"><title>${escape(t.title)}</title><style>
@font-face { font-family: Pretendard; src: url(data:font/woff2;base64,${fontData()}) format('woff2'); font-weight: 45 920; }
* { box-sizing: border-box; }
body { margin: 0; font: 11.5px/1.55 Pretendard, sans-serif; color: #18181b; }
h1 { margin: 0; font-size: 24px; } h2 { margin: 6mm 0 2mm; font-size: 14px; } p { margin: 1mm 0; }
.brand { color: #4347d9; font-weight: 700; } .meta, small { color: #52525b; } .lead { margin: 4mm 0; font-size: 15px; font-weight: 600; }
.cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2.5mm; } .card { padding: 3mm; border: 1px solid #d4d4d8; border-radius: 4px; }
.card b { display: block; font-size: 22px; } small { font-size: 9.5px; }
ul { margin: 0; padding-left: 5mm; } .note { padding: 1.5mm 3mm; border: 1px solid #d9a441; border-radius: 4px; }
</style></head><body>
<p class="brand">HackNyang ITOC</p><h1>${escape(t.title)}</h1>
<p class="meta">${escape(`${label.report.period} ${report.from} ~ ${report.to} · ${label.report.computedAt} ${time.replace('T', ' ')} (Asia/Seoul)`)}</p>
${isSample ? `<p class="note">${escape(label.report.sample)}</p>` : ''}
${report.excludesSensitive ? `<p class="note">${escape(label.report.sensitive)}</p>` : ''}
<p class="lead">${escape(fill(t.lead, { total: report.pcTotal, checked, danger: n(report.pcs.DANGER), blocks: n(report.blocks) }))}</p>
${report.unlinked > 0 ? `<p class="note">${escape(fill(t.unlinked, { n: report.unlinked }))}</p>` : ''}
<h2>${escape(t.pcs)}</h2>
<div class="cards">${PC_ORDER.map((s) => card(label.pcState[s], n(report.pcs[s]), t.pcNote[s])).join('')}</div>
<h2>${escape(t.guard)}</h2>
<div class="cards">${[
    card(label.metric.aiBlocks, n(report.blocks), t.blocksNote),
    card(t.devices, n(report.devices), t.devicesNote),
    card(t.tickets, n(report.tickets), fill(t.ticketsNote, { open: n(report.ticketsOpen) })),
  ].join('')}</div>
${
  report.blocksByReason.length > 0
    ? `<ul>${report.blocksByReason
        .slice(0, 5)
        .map((b) => `<li>${escape(`${label.blockReason[b.reason]}: ${n(b.count)}`)}</li>`)
        .join('')}</ul>`
    : ''
}
<p>${escape(fill(t.skills, { pending: n(report.skillsPending), approved: n(report.skillsApproved) }))}</p>
<h2>${escape(t.limits)}</h2>
<ul>${Object.values(t.limitList)
    .map((x) => `<li>${escape(x)}</li>`)
    .join('')}</ul>
</body></html>`;
}
