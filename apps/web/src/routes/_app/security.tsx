import { checkVerdict } from '@itoc/shared';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { ClipboardList, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Panel } from '@/components/panel';
import { TrustSummary, VerdictBadge, VerdictLegend } from '@/components/trust-summary';
import { requirePermission } from '@/lib/session';
import { pick, trustQuery } from '@/lib/trust';

// 내용은 공개된 정적 파일이라 숨길 것이 없다. 감사 로그를 보는 사람의 메뉴에만 둔다.
export const Route = createFileRoute('/_app/security')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'audit.read'),
  loader: ({ context }) => context.queryClient.ensureQueryData(trustQuery),
  component: Security,
});

function Security() {
  const { t } = useTranslation('trust');
  const { data: report } = useSuspenseQuery(trustQuery);
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('staffLead')}</p>
        </div>
        <Link to="/trust" className="hn-btn sm">
          {t('openPublic')}
        </Link>
      </div>
      <div className="grid gap-4">
        <TrustSummary report={report} />
        <Panel title={t('checks')} icon={ShieldCheck}>
          <ul className="m-0 grid list-none gap-5 p-0">
            {report.checks.map((check) => (
              <li key={check.id}>
                <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                  <span className="text-fg-2 tabular-nums">{check.id}</span>
                  {pick(check.name)}
                  <VerdictBadge verdict={checkVerdict(check)} />
                </h3>
                <ul className="m-0 mt-2 grid list-none gap-2 border-l border-line py-0 pl-3 text-sm">
                  {check.steps.map((step) => (
                    <li key={step.key}>
                      <span className="flex flex-wrap items-center gap-2">
                        {check.steps.length > 1 && <VerdictBadge verdict={step.verdict} />}
                        {pick(step.name)}
                      </span>
                      <span className="block">{pick(step.result)}</span>
                      <span className="block text-xs text-fg-2">
                        {step.date && (
                          <>
                            <span translate="no">{step.tool}</span>
                            {' · '}
                            {step.date} · <code>{step.codeCommit}</code>
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t('fixes')} icon={Wrench}>
          <ul className="m-0 grid list-none gap-3 p-0 text-sm">
            {report.fixes.map((fix) => (
              <li key={fix.commit + fix.text.ko}>
                {pick(fix.text)}
                <span className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-fg-2">
                  {t('severity')}: {t(`level.${fix.severity}`)} · <code>{fix.commit}</code> ·{' '}
                  {t('retest')} <VerdictBadge verdict={fix.retest} />
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t('risks')} icon={ShieldAlert}>
          <ul className="m-0 grid list-none gap-3 p-0 text-sm">
            {report.risks.map((risk) => (
              <li key={risk.text.ko}>
                <b>{pick(risk.text)}</b>
                <span className="block">{pick(risk.reason)}</span>
                <span className="block text-xs text-fg-2">
                  {t('owner')}: {pick(risk.owner)} · {t('reviewBy')}: {risk.reviewBy}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel title={t('notTested')} icon={ClipboardList}>
          <ul className="m-0 grid list-none gap-3 p-0 text-sm">
            {report.notTested.map((item) => (
              <li key={item.text.ko}>
                <b>{pick(item.text)}</b>
                <span className="block text-fg-2">{pick(item.plan)}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <div className="hn-panel p-4">
          <VerdictLegend
            verdicts={report.checks.flatMap((c) => [
              checkVerdict(c),
              ...c.steps.map((s) => s.verdict),
            ])}
          />
        </div>
      </div>
    </>
  );
}
