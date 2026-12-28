import {
  periods,
  type Preset,
  REPORT_FORMATS,
  REPORT_VIEWS,
  type Report,
  reportFilter,
  type ReportFilter,
  reportQuery,
  TICKET_KINDS,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { Building2, ChartLine, CircleCheck, Download, History, Tags, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AiReportPreview } from '@/components/ai-report';
import { FilterSelect } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { MetricCard, MetricInfo, MetricValue } from '@/components/metric';
import { Panel } from '@/components/panel';
import { Time } from '@/components/ticket-bits';
import { TrendChart } from '@/components/trend-chart';
import { formatDateTime, formatMinutes, toSeoulInput } from '@/lib/format';
import { categoryLabel } from '@/lib/labels';
import { aiReportPreviewQuery, reportExportsQuery, reportPreviewQuery } from '@/lib/reports';
import { agentsQuery, categoriesQuery, departmentsQuery, toQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/reports')({
  validateSearch: reportFilter.extend({ view: z.enum(REPORT_VIEWS) }).partial(),
  beforeLoad: ({ search }) => {
    const today = toSeoulInput(new Date()).slice(0, 10);
    if (!search.from || !search.to)
      throw redirect({ to: '/reports', search: { ...search, ...periods(today).thisWeek } });
    const { view, ...filter } = search;
    return { today, view, filter: { ...filter, from: search.from, to: search.to } };
  },
  component: Reports,
});

const FORMAT_NAMES = { xlsx: 'Excel', csv: 'CSV', pdf: 'PDF' };
const PRESETS: readonly Preset[] = ['today', 'thisWeek', 'lastWeek', 'thisMonth', 'lastMonth'];

function Reports() {
  const { t } = useTranslation('reports');
  const { t: te } = useTranslation('enums');
  const { user, today, view, filter } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const { data: agents = [] } = useQuery(agentsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: departments = [] } = useQuery(departmentsQuery);
  const valid = reportQuery.safeParse(filter).success;
  const preview = useQuery({ ...reportPreviewQuery(filter), enabled: valid && !view });
  const period = { from: filter.from, to: filter.to };
  const ai = useQuery({ ...aiReportPreviewQuery(period), enabled: valid && view === 'ai' });
  const shown = view ? ai : preview;
  const set = (change: Partial<ReportFilter>) =>
    void navigate({ search: { view, ...filter, ...change }, replace: true });

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('report.title')}</h1>
          <p className="hn-lead">{t('report.lead')}</p>
        </div>
        {valid && view === 'ai' && (
          <a
            href={`/api/reports/ai-security/export?${toQuery(period)}`}
            className="hn-btn"
            aria-label={`${t('report.download')} PDF`}
            download
          >
            <Download className="hn-i sm" aria-hidden />
            PDF
          </a>
        )}
        {valid && !view && (
          <div className="flex flex-wrap gap-2">
            {REPORT_FORMATS.map((format) => (
              <a
                key={format}
                href={`/api/reports/export?${toQuery({ ...filter, format })}`}
                className="hn-btn"
                aria-label={`${t('report.download')} ${FORMAT_NAMES[format]}`}
                download
              >
                <Download className="hn-i sm" aria-hidden />
                {FORMAT_NAMES[format]}
              </a>
            ))}
          </div>
        )}
      </div>
      <nav className="hn-seg mr-2 mb-3 max-w-full flex-wrap" aria-label={t('report.views')}>
        {([undefined, ...REPORT_VIEWS] as const).map((v) => (
          <Link
            key={v ?? 'work'}
            to="/reports"
            search={{ ...filter, view: v }}
            activeOptions={{ exact: true }}
            aria-current={view === v ? 'true' : undefined}
          >
            {t(`report.${v ?? 'work'}`)}
          </Link>
        ))}
      </nav>
      <nav className="hn-seg mb-3 max-w-full flex-wrap" aria-label={t('report.presets')}>
        {PRESETS.map((preset) => {
          const range = periods(today)[preset];
          return (
            <Link
              key={preset}
              to="/reports"
              search={{ view, ...filter, ...range }}
              activeOptions={{ exact: true }}
              aria-current={
                range.from === filter.from && range.to === filter.to ? 'true' : undefined
              }
            >
              {t(`report.${preset}`)}
            </Link>
          );
        })}
      </nav>
      <div className="hn-panel mb-4 grid grid-cols-2 items-end gap-2 p-3 md:grid-cols-3 xl:grid-cols-6">
        <Field
          label={t('report.from')}
          type="date"
          value={filter.from}
          max={filter.to}
          onChange={(e) => e.currentTarget.value && set({ from: e.currentTarget.value })}
        />
        <Field
          label={t('report.to')}
          type="date"
          value={filter.to}
          min={filter.from}
          onChange={(e) => e.currentTarget.value && set({ to: e.currentTarget.value })}
        />
        {!view && (
          <>
            {user.role !== 'AGENT' && (
              <FilterSelect
                label={te('report.agent')}
                value={filter.agentId}
                onChange={(v) => set({ agentId: v ? Number(v) : undefined })}
                options={agents.map((a) => [a.id, a.name])}
                isName
              />
            )}
            <FilterSelect
              label={te('report.department')}
              value={filter.departmentId}
              onChange={(v) => set({ departmentId: v === 'none' ? v : v ? Number(v) : undefined })}
              options={[
                ['none', te('report.noDepartment')],
                ...departments.map((d) => [d.id, d.name] as const),
              ]}
              isName
            />
            <FilterSelect
              label={te('report.category')}
              value={filter.categoryId}
              onChange={(v) => set({ categoryId: v ? Number(v) : undefined })}
              options={categories.map((c) => [c.id, categoryLabel(c.code, c.name)])}
            />
            <FilterSelect
              label={te('report.kind')}
              value={filter.kind}
              onChange={(v) => set({ kind: TICKET_KINDS.find((k) => k === v) })}
              options={TICKET_KINDS.map((k) => [k, te(`kind.${k}`)])}
            />
          </>
        )}
      </div>
      {!valid && (
        <p role="alert" className="hn-guard err">
          {t('report.invalidPeriod')}
        </p>
      )}
      <FormError error={view ? ai.error : preview.error} />
      <div
        className={`hn-grid ${shown.isPlaceholderData ? 'opacity-50' : ''}`}
        aria-busy={shown.isPlaceholderData}
      >
        {valid && view === 'ai' && ai.data && <AiReportPreview report={ai.data} />}
        {valid && !view && preview.data && <Preview report={preview.data} />}
        <ExportHistory />
      </div>
    </>
  );
}

function Preview({ report }: { report: Report }) {
  const { t } = useTranslation('reports');
  const { t: te } = useTranslation('enums');
  const { summary } = report;
  const { createdFrom: _from, createdTo: _to, ...conditions } = summary.received.filters;
  return (
    <>
      {report.excludesSensitive && (
        <p className="hn-guard text-sm">
          {t('report.ownOnly')} {t('metric.sensitive')}
        </p>
      )}
      <div className="hn-metrics itoc-long">
        <MetricCard metric={summary.received} />
        <MetricCard metric={summary.completed} />
        <MetricCard metric={summary.workMinutes} />
        <MetricCard metric={summary.reopenRate} />
        <MetricCard metric={summary.leadTime} />
        <MetricCard metric={summary.leadTimeP90} />
        <MetricCard metric={summary.firstResponse} />
        <div className="hn-panel grid content-center gap-2 p-4 text-sm">
          {[summary.open, summary.overdue].map((m) => (
            <div key={m.metric} className="flex items-center gap-1">
              <span className="text-fg-2">{te(`metric.${m.metric}`)}</span>
              <MetricInfo metric={m} />
              <MetricValue metric={m} className="ml-auto text-lg font-semibold" />
            </div>
          ))}
          <p className="text-xs text-fg-2">{t('report.currentNote')}</p>
        </div>
      </div>
      <div className="hn-grid c2">
        <Breakdown
          title={te('report.byAgent')}
          icon={Users}
          column={te('report.agent')}
          feedback
          rows={report.byAgent.map((r) => ({
            ...r,
            label: r.name ? <span translate="no">{r.name}</span> : te('report.unassigned'),
          }))}
        />
        <Breakdown
          title={te('report.byCategory')}
          icon={Tags}
          column={te('report.category')}
          rows={report.byCategory.map((r) => ({ ...r, label: categoryLabel(r.code, r.name) }))}
        />
        <Breakdown
          title={te('report.byDepartment')}
          icon={Building2}
          column={te('report.department')}
          rows={report.byDepartment.map((r) => ({
            ...r,
            label: r.name ? <span translate="no">{r.name}</span> : te('report.noDepartment'),
          }))}
        />
        <div className="hn-grid content-start">
          <Panel title={te('report.daily')} icon={ChartLine}>
            <TrendChart data={report.daily} filters={conditions} />
          </Panel>
          <Checks report={report} />
        </div>
      </div>
    </>
  );
}

type Cells = Pick<Report['byAgent'][number], 'received' | 'completed' | 'workMinutes'> &
  Partial<Pick<Report['byAgent'][number], 'feedbackAnswers'>>;
const COLUMNS = ['received', 'completed', 'workMinutes'] as const;

function Breakdown({
  title,
  icon,
  column,
  rows,
  feedback = false,
}: {
  title: string;
  icon: typeof Users;
  column: string;
  rows: (Cells & { id: number | null; label: ReactNode })[];
  /** 동료의 부탁에 답한 수도 보인다(담당자별 표). */
  feedback?: boolean;
}) {
  const { t } = useTranslation('enums');
  const columns = feedback ? ([...COLUMNS, 'feedbackAnswers'] as const) : COLUMNS;
  const total = (key: (typeof columns)[number]) =>
    rows.reduce((n, r) => n + (r[key]?.value ?? 0), 0);
  return (
    <Panel title={title} icon={icon} flush>
      <div className="hn-table-wrap">
        <table className="hn-table">
          <thead>
            <tr>
              <th scope="col">{column}</th>
              {columns.map((c) => (
                <th key={c} scope="col" className="text-right">
                  {t(`metric.${c}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id ?? 'none'}>
                <td>{r.label}</td>
                {columns.map((c) => {
                  const metric = r[c];
                  return (
                    <td key={c} className="text-right tabular-nums">
                      {metric ? <MetricValue metric={metric} /> : '-'}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="font-semibold">
              <td>{t('report.total')}</td>
              {columns.map((c) => (
                <td key={c} className="text-right tabular-nums">
                  {c === 'workMinutes' ? formatMinutes(total(c)) : total(c).toLocaleString()}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

function Checks({ report }: { report: Report }) {
  const { t } = useTranslation('reports');
  const { t: te } = useTranslation('enums');
  const ok = report.checks.every((c) => c.ok);
  const by = {
    agent: te('report.byAgent'),
    category: te('report.byCategory'),
    department: te('report.byDepartment'),
    daily: te('report.daily'),
    detail: te('report.detail'),
  };
  return (
    <Panel
      title={te('report.checks')}
      icon={CircleCheck}
      meta={
        <span className={`hn-badge ${ok ? 'ok' : 'err'}`}>
          {ok ? t('report.checksOk') : t('report.checksFail')}
        </span>
      }
    >
      <p className="text-sm">{t('report.checksLead')}</p>
      <details className="mt-2 text-sm" open={!ok}>
        <summary className="cursor-pointer">{t('chart.table')}</summary>
        <table className="hn-table mt-2">
          <thead>
            <tr>
              <th scope="col">{te('report.checks')}</th>
              <th scope="col">{te('report.metric')}</th>
              <th scope="col">{te('report.checkSum')}</th>
              <th scope="col">{te('report.checkTotal')}</th>
              <th scope="col">{te('report.value')}</th>
            </tr>
          </thead>
          <tbody>
            {report.checks.map((c) => (
              <tr key={`${c.by}-${c.metric}`}>
                <td>{by[c.by]}</td>
                <td>{te(`metric.${c.metric}`)}</td>
                <td className="tabular-nums">{c.sum.toLocaleString()}</td>
                <td className="tabular-nums">{c.total.toLocaleString()}</td>
                <td>{c.ok ? te('report.checkOk') : te('report.checkFail')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <p className="mt-3 text-xs text-fg-2">
        {t('report.detailCount', { count: report.detailCount })} · {t('metric.computedAt')}{' '}
        {formatDateTime(report.computedAt)}
      </p>
    </Panel>
  );
}

function ExportHistory() {
  const { t } = useTranslation('reports');
  const { data } = useQuery(reportExportsQuery);
  return (
    <Panel title={t('report.history')} icon={History} flush>
      {data?.total === 0 && <p className="p-4 text-sm text-fg-2">{t('report.noHistory')}</p>}
      {data && data.total > 0 && (
        <div className="hn-table-wrap">
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('report.createdAt')}</th>
                <th scope="col">{t('report.by')}</th>
                <th scope="col">{t('report.period', { ns: 'enums' })}</th>
                <th scope="col">{t('report.format')}</th>
                <th scope="col">{t('report.rows')}</th>
                <th scope="col">{t('report.checksum')}</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((e) => (
                <tr key={e.id}>
                  <td>
                    <Time value={e.createdAt} />
                  </td>
                  <td data-label={t('report.by')} translate="no">
                    {e.requestedByName}
                  </td>
                  <td data-label={t('report.period', { ns: 'enums' })}>
                    <Link
                      to="/reports"
                      search={e.params}
                      className="whitespace-nowrap text-brand-text"
                      title={t('report.reopen')}
                    >
                      {e.params.from} ~ {e.params.to}
                    </Link>
                    {e.params.view && (
                      <span className="hn-badge ml-1">{t(`report.${e.params.view}`)}</span>
                    )}
                  </td>
                  <td data-label={t('report.format')}>{e.format.toUpperCase()}</td>
                  <td data-label={t('report.rows')} className="tabular-nums">
                    {e.rowCount?.toLocaleString()}
                  </td>
                  <td
                    data-label={t('report.checksum')}
                    className="font-mono text-xs"
                    title={e.checksum ?? undefined}
                    translate="no"
                  >
                    {e.checksum?.slice(0, 12)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
