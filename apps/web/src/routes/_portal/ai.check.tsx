import { AI_PLATFORMS, type AiPlatform, CHECK_CODE_MINUTES } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Download, ScanSearch } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckResult, Emergency, StateBadge } from '@/components/ai';
import { FormError } from '@/components/form';
import { Panel } from '@/components/panel';
import { checkProgressQuery, downloadCheck } from '@/lib/ai';
import { formatDateTime } from '@/lib/format';

export const Route = createFileRoute('/_portal/ai/check')({ component: Check });

function Check() {
  const { t } = useTranslation('ai');
  /** 점검보다 먼저 묻는다. 이미 실행한 사람에게 필요한 것은 점검이 아니다. */
  const [ran, setRan] = useState<boolean | null>(null);
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/ai" className="text-brand-text">
              {t('home.title')}
            </Link>
          </p>
          <h1 className="hn-h1">{t('check.title')}</h1>
          <p className="hn-lead">{t('check.lead')}</p>
        </div>
      </div>
      {ran === null && (
        <Panel title={t('check.first')}>
          <p>{t('check.firstHint')}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className="hn-btn danger" onClick={() => setRan(true)}>
              {t('check.yes')}
            </button>
            <button type="button" className="hn-btn primary" onClick={() => setRan(false)}>
              {t('check.no')}
            </button>
          </div>
        </Panel>
      )}
      {ran === true && (
        <>
          <Emergency />
          <p className="mb-3">{t('check.notNow')}</p>
          <div className="flex flex-wrap gap-2">
            <Link to="/ai/report" className="hn-btn primary">
              {t('home.report')}
            </Link>
            <button type="button" className="hn-btn ghost" onClick={() => setRan(null)}>
              {t('check.back')}
            </button>
          </div>
        </>
      )}
      {ran === false && <Run />}
    </>
  );
}

function Run() {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const [platform, setPlatform] = useState<AiPlatform>('WINDOWS');
  const download = useMutation({ mutationFn: downloadCheck });
  const issued = download.data;
  return (
    <div className="grid gap-4">
      <div className="hn-grid c2">
        <Panel title={t('check.reads')}>
          <ul className="m-0 grid list-disc gap-1.5 pl-5">
            {(['a', 'windows', 'b', 'c'] as const).map((k) => (
              <li key={k}>{t(`check.readsList.${k}`)}</li>
            ))}
          </ul>
        </Panel>
        <Panel title={t('check.sends')}>
          <ul className="m-0 grid list-disc gap-1.5 pl-5">
            {(['a', 'windows', 'b', 'c'] as const).map((k) => (
              <li key={k}>{t(`check.sendsList.${k}`)}</li>
            ))}
          </ul>
        </Panel>
      </div>
      <Panel title={t('check.download')} icon={Download}>
        <fieldset className="m-0 mb-4 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-semibold">{t('check.platform')}</legend>
          <div className="flex flex-wrap gap-2">
            {AI_PLATFORMS.map((p) => (
              <label key={p} className="itoc-choice">
                <input
                  type="radio"
                  name="platform"
                  checked={p === platform}
                  onChange={() => {
                    setPlatform(p);
                    download.reset();
                  }}
                />
                {te(`aiPlatform.${p}`)}
              </label>
            ))}
          </div>
        </fieldset>
        <button
          type="button"
          className="hn-btn primary"
          disabled={download.isPending}
          onClick={() => download.mutate(platform)}
        >
          <Download className="hn-i sm" aria-hidden />
          {t('check.get')}
        </button>
        <p className="mt-2 text-xs text-fg-2">{t('check.once', { minutes: CHECK_CODE_MINUTES })}</p>
        <FormError error={download.error} />
        {issued && (
          <ol className="mt-4 mb-0 grid list-decimal gap-1.5 pl-5">
            {(['a', 'b', 'c'] as const).map((k) => (
              <li key={k}>{t(`check.${issued.platform}.${k}`)}</li>
            ))}
          </ol>
        )}
      </Panel>
      {issued && <Progress key={issued.code} code={issued.code} expiresAt={issued.expiresAt} />}
    </div>
  );
}

function Progress({ code, expiresAt }: { code: string; expiresAt: Date }) {
  const { t } = useTranslation('ai');
  const { data, error } = useQuery(checkProgressQuery(code));
  const result = data?.result;
  return (
    <Panel
      title={t('result.title')}
      icon={ScanSearch}
      meta={result && <StateBadge state={result.verdict} />}
    >
      <div role="status">
        {!result && data?.state !== 'EXPIRED' && (
          <p>{t('check.waiting', { time: formatDateTime(expiresAt) })}</p>
        )}
        {data?.state === 'EXPIRED' && <p className="hn-guard warn">{t('check.expired')}</p>}
        {result && (
          <p className="mb-3 text-sm text-fg-2">
            <span translate="no">{result.pcName}</span> · {formatDateTime(result.createdAt)}
          </p>
        )}
      </div>
      <FormError error={error} />
      {result?.verdict === 'DANGER' && <Emergency />}
      {result?.ticketNo && (
        <p className="hn-guard mb-4">
          {t('result.ticket')} <b translate="no">{result.ticketNo}</b>
        </p>
      )}
      {result && <CheckResult {...result} />}
    </Panel>
  );
}
