import type { Dashboard as DashboardData, Metric } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ChartLine, Clock, Laptop, Network, Repeat, Tags, Users } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { FormError } from '@/components/form';
import { MetricBars, MetricCard, MetricInfo, MetricValue } from '@/components/metric';
import { Panel } from '@/components/panel';
import { Due, StatusBadge } from '@/components/ticket-bits';
import { TrendChart } from '@/components/trend-chart';
import { formatDateTime } from '@/lib/format';
import { categoryLabel } from '@/lib/labels';
import { dashboardQuery } from '@/lib/reports';

export const Route = createFileRoute('/_app/dashboard')({ component: Dashboard });

function Dashboard() {
  const { t } = useTranslation('reports');
  const { data, error } = useQuery(dashboardQuery);
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('dashboard.title')}</h1>
          {data && (
            <p className="hn-lead">
              {t('dashboard.lead', { today: data.today, time: formatDateTime(data.computedAt) })}
            </p>
          )}
        </div>
        <Link to="/reports" className="hn-btn primary">
          {t('report.title')}
        </Link>
      </div>
      <FormError error={error} />
      {data && <Content data={data} />}
    </>
  );
}

function Content({ data }: { data: DashboardData }) {
  const { t } = useTranslation('reports');
  const { t: te } = useTranslation('enums');
  const { cards } = data;
  const week = t('dashboard.week', { from: data.weekFrom.slice(5) });
  return (
    <div className="hn-grid">
      {data.excludesSensitive && <p className="hn-guard text-sm">{t('metric.sensitive')}</p>}
      <div className="hn-grid c4">
        <MetricCard metric={cards.todayReceived} caption={t('dashboard.today')} />
        <MetricCard metric={cards.todayCompleted} caption={t('dashboard.today')} />
        <MetricCard metric={cards.weekReceived} caption={week} />
        <MetricCard metric={cards.weekCompleted} caption={week} />
        <MetricCard metric={cards.open} />
        <MetricCard metric={cards.overdue} state="crit" />
        <MetricCard metric={cards.unassigned} state="warn" />
        <MetricCard metric={data.ipDuplicates} caption={t('dashboard.last7')} state="warn" />
      </div>
      <div className="hn-grid main-side">
        <div className="hn-grid">
          <Agents agents={data.agents} />
          <Panel title={t('dashboard.trend')} icon={ChartLine}>
            <TrendChart data={data.trend} />
          </Panel>
          <Panel
            title={t('dashboard.categories')}
            icon={Tags}
            meta={data.categories[0] && <MetricInfo metric={data.categories[0].received} />}
          >
            <MetricBars
              rows={data.categories.map((c) => ({
                key: c.id,
                label: categoryLabel(c.code, c.name),
                metric: c.received,
              }))}
            />
          </Panel>
        </div>
        <div className="hn-grid">
          <Panel
            title={t('dashboard.overdueTickets')}
            icon={Clock}
            meta={<MetricInfo metric={cards.overdue} />}
          >
            {data.overdueTickets.length === 0 && (
              <p className="text-sm text-fg-2">{t('dashboard.noOverdue')}</p>
            )}
            <ul className="m-0 grid list-none gap-3 p-0 text-sm">
              {data.overdueTickets.map((ticket) => (
                <li key={ticket.id}>
                  <Link
                    to="/tickets/$id"
                    params={{ id: ticket.id }}
                    className="block truncate font-semibold text-fg"
                    translate="no"
                  >
                    {ticket.title}
                  </Link>
                  <span className="mt-1 flex flex-wrap items-center gap-2 text-fg-2">
                    <StatusBadge status={ticket.status} />
                    <span translate="no">{ticket.assigneeName}</span>
                    <Due ticket={ticket} />
                  </span>
                </li>
              ))}
            </ul>
            {(cards.overdue.value ?? 0) > data.overdueTickets.length && (
              <Link
                to="/tickets"
                search={{ overdue: true, sort: 'due' }}
                className="mt-3 inline-block text-sm text-brand-text"
              >
                {t('dashboard.all')} ({cards.overdue.value})
              </Link>
            )}
          </Panel>
          <Recurring data={data} />
          <Panel
            title={t('dashboard.assets')}
            icon={Laptop}
            meta={data.assets[0] && <MetricInfo metric={data.assets[0].count} />}
          >
            <Counts
              rows={[
                ...data.assets.map(
                  (a) => [te(`assetStatus.${a.status}`), a.count] as [string, Metric],
                ),
                [te('metric.warrantySoon'), data.warrantySoon],
              ]}
            />
          </Panel>
          <Panel
            title={t('dashboard.ips')}
            icon={Network}
            meta={data.ips[0] && <MetricInfo metric={data.ips[0].count} />}
          >
            <Counts
              rows={[
                ...data.ips.map(
                  (ip) => [te(`ipStatus.${ip.status}`), ip.count] as [string, Metric],
                ),
                [te('metric.ipFree'), data.ipFree],
              ]}
            />
            <p className="mt-3 text-xs text-fg-2">{t('detail.ledgerNote', { ns: 'ledger' })}</p>
          </Panel>
        </div>
      </div>
    </div>
  );
}

const Counts = ({ rows }: { rows: [string, Metric][] }) => (
  <dl className="m-0 grid grid-cols-[1fr_auto] gap-y-2 text-sm">
    {rows.map(([label, metric]) => (
      <div key={label} className="contents">
        <dt className="text-fg-2">{label}</dt>
        <dd className="m-0 text-right font-semibold tabular-nums">
          <MetricValue metric={metric} />
        </dd>
      </div>
    ))}
  </dl>
);

function Agents({ agents }: { agents: DashboardData['agents'] }) {
  const { t } = useTranslation('reports');
  const columns = ['open', 'overdue', 'weekCompleted', 'weekMinutes'] as const;
  const [first] = agents;
  return (
    <Panel title={t('dashboard.agents')} icon={Users} flush>
      <div className="hn-table-wrap">
        <table className="hn-table stack">
          <thead>
            <tr>
              <th scope="col">{t('dashboard.agent')}</th>
              {columns.map((c) => (
                <th key={c} scope="col">
                  <span className="inline-flex items-center gap-1">
                    {t(`dashboard.${c}`)}
                    {first && <MetricInfo metric={first[c]} />}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {agents.map((a) => (
              <tr key={a.id}>
                <td className="font-semibold" translate="no">
                  {a.name}
                </td>
                {columns.map((c) => (
                  <td key={c} data-label={t(`dashboard.${c}`)} className="tabular-nums">
                    <MetricValue
                      metric={a[c]}
                      className={c === 'overdue' && a[c].value ? 'font-semibold text-err!' : ''}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}

function Recurring({ data }: { data: DashboardData }) {
  const { t } = useTranslation('reports');
  const rows = [
    ...data.recurringAssets.map((a) => ({
      key: `a${a.id}`,
      label: `${a.assetTag} ${a.model}`,
      kind: t('dashboard.recurringAsset'),
      metric: a.count,
    })),
    ...data.recurringAreas.map((a) => ({
      key: `c${a.category.id}-${a.departmentName}`,
      label: `${a.departmentName} · ${categoryLabel(a.category.code, a.category.name)}`,
      kind: t('dashboard.recurringArea'),
      metric: a.count,
    })),
  ];
  return (
    <Panel
      title={t('dashboard.recurring')}
      icon={Repeat}
      meta={rows[0] && <MetricInfo metric={rows[0].metric} />}
    >
      {rows.length === 0 && <p className="text-sm text-fg-2">{t('dashboard.noRecurring')}</p>}
      <ul className="m-0 grid list-none gap-2 p-0 text-sm">
        {rows.map((r) => (
          <li key={r.key} className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1">
              <span translate="no">{r.label}</span>
              <span className="block text-xs text-fg-2">{r.kind}</span>
            </span>
            <MetricValue metric={r.metric} className="font-semibold tabular-nums" />
          </li>
        ))}
      </ul>
    </Panel>
  );
}
