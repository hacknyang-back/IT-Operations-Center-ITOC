import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { healthQuery } from '@/lib/session';

/** 샘플 데이터가 들어 있는 서버임을 모든 화면에 표시한다. */
export function SampleDataBadge() {
  const { t } = useTranslation();
  const { data } = useQuery(healthQuery);
  if (data?.dataMode !== 'SAMPLE') return null;
  return (
    <span className="hn-badge warn" title={t('sampleDataHint')}>
      {t('sampleData')}
    </span>
  );
}

export function BuildInfo() {
  const { t } = useTranslation();
  const { data, isError } = useQuery(healthQuery);
  return (
    <span translate="no">
      {data ? (
        <>
          v{data.version} · <code>{data.commit}</code>
        </>
      ) : (
        isError && t('buildUnknown')
      )}
    </span>
  );
}
