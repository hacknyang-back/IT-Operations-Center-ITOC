import { checkVerdict } from '@itoc/shared';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { TrustSummary, VerdictBadge, VerdictLegend } from '@/components/trust-summary';
import { pick, trustQuery } from '@/lib/trust';

/** 로그인 전에 볼 수 있는 요약. 자세한 내용은 IT팀 화면 /security에 있다. */
export const Route = createFileRoute('/_portal/trust')({
  loader: ({ context }) => context.queryClient.ensureQueryData(trustQuery),
  component: Trust,
});

function Trust() {
  const { t } = useTranslation('trust');
  const { data: report } = useSuspenseQuery(trustQuery);
  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-4">
        <img src="/brand/atlas-mark.svg" alt="" width="64" height="64" />
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('publicLead')}</p>
        </div>
      </div>
      <TrustSummary report={report} />
      <div className="hn-panel">
        <div className="hn-table-wrap">
          <table className="hn-table">
            <thead>
              <tr>
                <th scope="col">{t('area')}</th>
                <th scope="col">{t('verdict')}</th>
              </tr>
            </thead>
            <tbody>
              {report.checks.map((check) => (
                <tr key={check.id}>
                  <td>{pick(check.name)}</td>
                  <td>
                    <VerdictBadge verdict={checkVerdict(check)} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line p-4">
          <VerdictLegend verdicts={report.checks.map(checkVerdict)} />
        </div>
      </div>
    </div>
  );
}
