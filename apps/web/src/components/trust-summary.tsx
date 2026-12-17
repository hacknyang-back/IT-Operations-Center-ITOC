import { checkVerdict, type TrustReport, type Verdict, VERDICTS } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { formatDateTime } from '@/lib/format';
import { healthQuery } from '@/lib/session';
import { pick, VERDICT_TONE } from '@/lib/trust';

/** 판정 용어는 문서와 화면이 같은 영어 낱말을 쓴다(docs/QUALITY_GATES.md 1절). 뜻은 VerdictLegend가 설명한다. */
export const VerdictBadge = ({ verdict }: { verdict: Verdict }) => (
  <span className={`hn-badge ${VERDICT_TONE[verdict]} whitespace-nowrap`} translate="no">
    {verdict.replace('_', ' ')}
  </span>
);

/** 실행 중인 빌드와 점검한 코드가 다르면 결과를 그대로 믿을 수 없다고 알린다. */
export function TrustSummary({ report }: { report: TrustReport }) {
  const { t } = useTranslation('trust');
  const health = useQuery(healthQuery);
  const verdicts = report.checks.map(checkVerdict);
  return (
    <section className="hn-panel p-4" aria-label={t('summary')}>
      {health.data && health.data.codeCommit !== report.codeCommit && (
        <p role="alert" className="mb-4 flex flex-wrap items-baseline gap-2 text-sm">
          <span className="hn-badge err">{t('mismatch')}</span>
          {t('mismatchDetail', { running: health.data.codeCommit, checked: report.codeCommit })}
        </p>
      )}
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-2 p-0">
        {VERDICTS.toReversed()
          .map((v) => [v, verdicts.filter((x) => x === v).length] as const)
          .filter(([, count]) => count > 0)
          .map(([v, count]) => (
            <li key={v} className="flex items-center gap-2" data-verdict={v}>
              <VerdictBadge verdict={v} />
              <b className="tabular-nums">{count}</b>
            </li>
          ))}
      </ul>
      <p className="mt-3 text-sm text-fg-2">
        {t('basis', {
          count: report.checks.length,
          when: formatDateTime(new Date(report.generatedAt)),
          commit: report.codeCommit,
          version: report.version,
        })}{' '}
        {pick(report.environment)}
      </p>
      <p className="mt-1 text-sm text-fg-2">{t('disclaimer')}</p>
    </section>
  );
}

export function VerdictLegend({ verdicts }: { verdicts: Verdict[] }) {
  const { t } = useTranslation('trust');
  return (
    <dl className="m-0 grid gap-x-3 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
      {VERDICTS.toReversed()
        .filter((v) => verdicts.includes(v))
        .map((v) => (
          <div key={v} className="contents">
            <dt>
              <VerdictBadge verdict={v} />
            </dt>
            <dd className="m-0 text-fg-2">{t(`meaning.${v}`)}</dd>
          </div>
        ))}
    </dl>
  );
}
