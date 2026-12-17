import type { Metric } from '@itoc/shared';
import { useRouter } from '@tanstack/react-router';
import { Info } from 'lucide-react';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/lib/format';
import { formatMetric } from '@/lib/reports';
import { L } from '../../../../packages/hacknyang-shared-foundation/dist/hn-foundation.esm.js';

/** 서버가 만든 근거 목록 주소로 이동한다. 새 탭으로 열기도 된다. */
function SourceLink({
  href,
  className,
  children,
}: {
  href: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        router.history.push(href);
      }}
    >
      {children}
    </a>
  );
}

/** 누르면 그 숫자를 만든 목록이 열린다. 0건이면 열 목록이 없으므로 글자만 보인다. */
export function MetricValue({ metric, className = '' }: { metric: Metric; className?: string }) {
  const text = formatMetric(metric);
  if (!metric.value) return <span className={`text-fg-2 ${className}`}>{text}</span>;
  return (
    <SourceLink href={metric.sourceListUrl} className={`text-fg hover:underline ${className}`}>
      {text}
    </SourceLink>
  );
}

/** ⓘ: 정의·계산 함수·조건·기준 시각 */
export function MetricInfo({ metric }: { metric: Metric }) {
  const { t } = useTranslation('reports');
  const id = useId();
  const name = t(`metric.${metric.metric}`, { ns: 'enums' });
  const filters = Object.entries(metric.filters);
  return (
    <>
      <button
        type="button"
        className="hn-btn ghost icon sm"
        aria-label={t('metric.info', { name })}
        popoverTarget={id}
      >
        <Info className="hn-i sm" />
      </button>
      <div id={id} popover="auto" className="itoc-source">
        <p className="mb-1 font-semibold">{name}</p>
        <p className="mb-3">{t(`metricDefinition.${metric.metric}`, { ns: 'enums' })}</p>
        <dl className="m-0 mb-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs">
          <dt className="text-fg-2">{t('metric.source')}</dt>
          <dd className="m-0 font-mono" translate="no">
            metrics.ts · {metric.metric}
          </dd>
          <dt className="text-fg-2">{t('metric.filters')}</dt>
          <dd className="m-0 break-words font-mono" translate="no">
            {filters.length === 0
              ? t('metric.noFilters')
              : filters.map(([k, v]) => (
                  <span key={k} className="block">
                    {k}={String(v)}
                  </span>
                ))}
          </dd>
          <dt className="text-fg-2">{t('metric.computedAt')}</dt>
          <dd className="m-0">{formatDateTime(metric.computedAt)}</dd>
        </dl>
        <SourceLink href={metric.sourceListUrl} className="font-semibold text-brand-text">
          {t('metric.openList')}
        </SourceLink>
      </div>
    </>
  );
}

export function MetricCard({
  metric,
  caption,
  state,
}: {
  metric: Metric;
  caption?: string;
  state?: 'warn' | 'crit';
}) {
  const { t } = useTranslation('enums');
  const alert = metric.value ? state : undefined;
  return (
    <div className="hn-panel hn-metric hn-m" data-kind="value" data-state={alert}>
      <div className="main">
        <div className="label">
          {t(`metric.${metric.metric}`)}
          <MetricInfo metric={metric} />
        </div>
        {alert && (
          <div className="state">
            <span className={`hn-dot ${alert === 'crit' ? 'err' : 'warn'}`} />
            <b>{L(alert)}</b>
          </div>
        )}
      </div>
      <b className="hn-m-num">
        <MetricValue metric={metric} className="no-underline" />
      </b>
      {caption && <div className="foot">{caption}</div>}
    </div>
  );
}

export interface BarRow {
  key: string | number;
  label: ReactNode;
  metric: Metric;
}

/** 크기 비교용 가로 막대. 값은 막대 끝에 있고 근거 목록으로 이어진다. */
export function MetricBars({ rows }: { rows: readonly BarRow[] }) {
  const max = Math.max(1, ...rows.map((r) => r.metric.value ?? 0));
  return (
    <ul className="m-0 grid list-none gap-2 p-0 text-sm">
      {rows.map((r) => (
        <li
          key={r.key}
          className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-center gap-3"
        >
          <span className="truncate">{r.label}</span>
          <span className="flex items-center gap-2">
            <span
              className="h-3 rounded-r-sm bg-[var(--hn-chart-1)]"
              style={{ width: `${((r.metric.value ?? 0) / max) * 80}%` }}
              aria-hidden
            />
            <MetricValue metric={r.metric} className="tabular-nums" />
          </span>
        </li>
      ))}
    </ul>
  );
}
