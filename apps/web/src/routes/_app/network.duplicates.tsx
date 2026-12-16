import { ipDuplicatesQuery } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/empty-state';
import { FormError } from '@/components/form';
import { LedgerNote } from '@/components/ledger-note';
import { Time } from '@/components/ticket-bits';
import { ipDuplicatesListQuery } from '@/lib/reports';

export const Route = createFileRoute('/_app/network/duplicates')({
  validateSearch: ipDuplicatesQuery,
  component: Duplicates,
});

function Duplicates() {
  const { t } = useTranslation('reports');
  const { from, to } = Route.useSearch();
  const { data, error } = useQuery(ipDuplicatesListQuery({ from, to }));
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/network" className="text-brand-text">
              {t('network.title', { ns: 'ledger' })}
            </Link>
          </p>
          <h1 className="hn-h1">{t('duplicates.title')}</h1>
          <p className="hn-lead">
            {t('duplicates.lead')} {from && `(${from} ~ ${to ?? ''})`}
          </p>
        </div>
      </div>
      <LedgerNote />
      <FormError error={error} />
      <div className="hn-panel">
        {data?.length === 0 && <EmptyState>{t('duplicates.empty')}</EmptyState>}
        {data && data.length > 0 && (
          <div className="hn-table-wrap">
            <table className="hn-table stack">
              <thead>
                <tr>
                  <th scope="col">{t('duplicates.when')}</th>
                  <th scope="col">{t('network.address', { ns: 'ledger' })}</th>
                  <th scope="col">{t('field.macAddress', { ns: 'ledger' })}</th>
                  <th scope="col">{t('duplicates.reason')}</th>
                  <th scope="col">{t('duplicates.who')}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <Time value={d.createdAt} />
                    </td>
                    <td data-label={t('network.address', { ns: 'ledger' })}>
                      <Link
                        to="/network/ips"
                        search={{ q: d.reason === 'MAC_TAKEN' ? (d.macAddress ?? '') : d.address }}
                        className="font-mono font-semibold text-fg"
                        translate="no"
                      >
                        {d.address}
                      </Link>
                    </td>
                    <td
                      data-label={t('field.macAddress', { ns: 'ledger' })}
                      className="font-mono text-xs"
                      translate="no"
                    >
                      {d.macAddress}
                    </td>
                    <td data-label={t('duplicates.reason')}>{t(`duplicates.${d.reason}`)}</td>
                    <td data-label={t('duplicates.who')} translate="no">
                      {d.actorName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
