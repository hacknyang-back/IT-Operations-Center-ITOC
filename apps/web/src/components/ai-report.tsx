import { type AiReport, PC_STATES } from '@itoc/shared';
import { Link } from '@tanstack/react-router';
import { Ban, MonitorCheck, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { StateBadge } from './ai';
import { MetricBars, MetricCard } from './metric';
import { Panel } from './panel';

/** 대표용 "AI 보안" 한 장의 미리보기. PDF와 같은 숫자, 같은 문장이다. */
export function AiReportPreview({ report }: { report: AiReport }) {
  const { t } = useTranslation('enums');
  const { t: tr } = useTranslation('reports');
  const { pcs } = report;
  const checked = report.pcTotal - (pcs.NONE.value ?? 0) - (pcs.STALE.value ?? 0);
  return (
    <>
      {report.excludesSensitive && <p className="hn-guard text-sm">{tr('metric.sensitive')}</p>}
      <p className="text-lg font-semibold" data-testid="ai-report-lead">
        {t('aiReport.lead', {
          total: report.pcTotal,
          checked,
          danger: pcs.DANGER.value ?? 0,
          blocks: report.blocks.value ?? 0,
        })}
      </p>
      {report.unlinked > 0 && (
        <p className="hn-guard warn text-sm">
          {t('aiReport.unlinked', { n: report.unlinked })}{' '}
          <Link
            to="/ai-security"
            search={{ view: 'results', unlinked: true }}
            className="text-brand-text"
          >
            {t('aiReport.unlinkedOpen')}
          </Link>
        </p>
      )}
      <div className="hn-metrics itoc-long">
        <MetricCard metric={report.blocks} caption={t('aiReport.blocksNote')} />
        <MetricCard
          metric={report.tickets}
          caption={`${t('aiReport.tickets')}. ${t('aiReport.ticketsNote', { open: report.ticketsOpen.value ?? 0 })}`}
        />
        <MetricCard metric={report.devices} caption={t('aiReport.devicesNote')} />
        <MetricCard
          metric={report.skillsPending}
          caption={t('aiReport.skills', {
            pending: report.skillsPending.value ?? 0,
            approved: report.skillsApproved.value ?? 0,
          })}
        />
      </div>
      <div className="hn-grid c2">
        <Panel title={t('aiReport.pcs')} icon={MonitorCheck}>
          <MetricBars
            rows={PC_STATES.map((s) => ({
              key: s,
              label: <StateBadge state={s} />,
              metric: pcs[s],
            }))}
          />
        </Panel>
        <div className="hn-grid content-start">
          {report.blocksByReason.length > 0 && (
            <Panel title={t('metric.aiBlocks')} icon={Ban}>
              <MetricBars
                rows={report.blocksByReason.map((b) => ({
                  key: b.reason,
                  label: t(`blockReason.${b.reason}`),
                  metric: b.count,
                }))}
              />
            </Panel>
          )}
          <Panel title={t('aiReport.limits')} icon={TriangleAlert}>
            <ul className="m-0 grid list-disc gap-1.5 pl-5 text-sm">
              {(['a', 'b', 'c', 'd'] as const).map((n) => (
                <li key={n}>{t(`aiReport.limitList.${n}`)}</li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </>
  );
}
