import type { AssetStatus } from '@itoc/shared';
import { useTranslation } from 'react-i18next';

const CLASS: Record<AssetStatus, string> = {
  IN_USE: 'ok',
  SPARE: '',
  REPAIR: 'warn',
  RETIRED: '',
  LOST: 'err',
};

export function AssetStatusBadge({ status }: { status: AssetStatus }) {
  const { t } = useTranslation('enums');
  return <span className={`hn-badge ${CLASS[status]}`}>{t(`assetStatus.${status}`)}</span>;
}
