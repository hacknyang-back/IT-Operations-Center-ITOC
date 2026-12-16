import { IP_STATUSES, type IpFilter, ipListQuery } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Download } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect, useRowKeys } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { IpTable } from '@/components/ip-table';
import { LedgerNote } from '@/components/ledger-note';
import { Pager } from '@/components/pager';
import { ipsQuery, subnetsQuery } from '@/lib/ledger';
import { toQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/network/ips')({
  validateSearch: ipListQuery,
  component: Ips,
});

function Ips() {
  const { t } = useTranslation('ledger');
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const list = useQuery(ipsQuery(search));
  const { data: subnets = [] } = useQuery(subnetsQuery);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowKeys(body);
  const { page, pageSize, ...filter } = search;
  const set = (change: IpFilter) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/network" className="text-brand-text">
              {t('network.title')}
            </Link>
          </p>
          <h1 className="hn-h1">{t('network.allIps')}</h1>
        </div>
        <a href={`/api/ips/export?${toQuery(filter)}`} className="hn-btn">
          <Download className="hn-i sm" aria-hidden />
          {t('network.export')}
        </a>
      </div>
      <LedgerNote />
      <div className="hn-panel">
        <form
          className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            set({ q: q || undefined });
          }}
        >
          <Field
            key={filter.q ?? ''}
            label={t('network.searchIps')}
            name="q"
            type="search"
            defaultValue={filter.q}
            placeholder={t('network.searchHint')}
            maxLength={100}
            className="col-span-2"
          />
          <FilterSelect
            label={t('field.status')}
            value={filter.status}
            onChange={(v) => set({ status: IP_STATUSES.find((x) => x === v) })}
            options={IP_STATUSES.map((x) => [x, t(`ipStatus.${x}`, { ns: 'enums' })])}
          />
          <FilterSelect
            label={t('network.subnet')}
            value={filter.subnetId}
            onChange={(v) => set({ subnetId: v ? Number(v) : undefined })}
            options={subnets.map((s) => [s.id, `${s.cidr} ${s.name}`])}
            isName
          />
        </form>
        <FormError error={list.error} />
        {list.data && <IpTable ips={list.data.items} showSubnet bodyRef={body} />}
        {list.data?.items.length === 0 && <EmptyState>{t('network.emptyIps')}</EmptyState>}
        {list.data && (
          <Pager
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPage={(next) => void navigate({ search: { ...search, page: next } })}
          />
        )}
      </div>
    </>
  );
}
