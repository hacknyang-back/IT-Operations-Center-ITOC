import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** 실제 네트워크를 탐지한 것처럼 보이지 않도록 IP 대장 화면마다 둔다. */
export function LedgerNote() {
  const { t } = useTranslation('ledger');
  return (
    <p className="hn-guard mb-4 text-sm">
      <Info className="hn-i shrink-0" aria-hidden />
      {t('network.ledgerNote')}
    </p>
  );
}
