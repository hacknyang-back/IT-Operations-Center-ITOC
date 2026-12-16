import { useTranslation } from 'react-i18next';
import { Facts } from './panel';

/** 담당자가 직원에게 불러 줄 번호와 코드. 이 화면을 닫으면 다시 볼 수 없다. */
export function AccessCode({ ticketNo, code }: { ticketNo: string; code: string }) {
  const { t } = useTranslation('portal');
  return (
    <div className="grid gap-3" role="status">
      <Facts
        items={[
          [
            t('done.ticketNo'),
            <b key="no" className="font-mono text-lg" translate="no">
              {ticketNo}
            </b>,
          ],
          [
            t('done.code'),
            <b key="code" className="font-mono text-lg" translate="no" data-testid="access-code">
              {code}
            </b>,
          ],
        ]}
      />
      <p className="hn-guard warn text-sm">{t('code.hint', { ns: 'tickets' })}</p>
    </div>
  );
}
