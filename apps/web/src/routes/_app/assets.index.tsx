import {
  ASSET_STATUSES,
  ASSET_TYPES,
  type AssetFilter,
  assetListQuery,
  can,
  WARRANTY_SOON_DAYS,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Download, Upload } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AssetStatusBadge } from '@/components/asset-badge';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect, useRowKeys } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { ImportDialog } from '@/components/import-dialog';
import { Pager } from '@/components/pager';
import { assetsQuery, locationsQuery, placeLabel } from '@/lib/ledger';
import { departmentsQuery, toQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/assets/')({
  validateSearch: assetListQuery,
  component: Assets,
});

function Assets() {
  const { t } = useTranslation('ledger');
  const { t: te } = useTranslation('enums');
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = Route.useRouteContext();
  const list = useQuery(assetsQuery(search));
  const { data: departments = [] } = useQuery(departmentsQuery);
  const { data: locations = [] } = useQuery(locationsQuery);
  const [importing, setImporting] = useState(false);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowKeys(body);

  const { page, pageSize, sort, ...filter } = search;
  const set = (change: AssetFilter) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('assets.title')}</h1>
          <p className="hn-lead">{t('assets.lead')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/assets/export?${toQuery(filter)}`} className="hn-btn">
            <Download className="hn-i sm" aria-hidden />
            {t('assets.export')}
          </a>
          {can(user.role, 'asset.write') && (
            <>
              <button type="button" className="hn-btn" onClick={() => setImporting(true)}>
                <Upload className="hn-i sm" aria-hidden />
                {t('assets.import')}
              </button>
              <Link to="/assets/new" className="hn-btn primary">
                {t('assets.new')}
              </Link>
            </>
          )}
        </div>
      </div>
      <div className="hn-panel">
        <form
          className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-4 xl:grid-cols-7"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            set({ q: q || undefined });
          }}
        >
          <Field
            key={filter.q ?? ''}
            label={t('search', { ns: 'tickets' })}
            name="q"
            type="search"
            defaultValue={filter.q}
            placeholder={t('assets.searchHint')}
            maxLength={100}
            className="col-span-2"
          />
          <FilterSelect
            label={t('assets.type')}
            value={filter.type}
            onChange={(v) => set({ type: ASSET_TYPES.find((x) => x === v) })}
            options={ASSET_TYPES.map((x) => [x, te(`assetType.${x}`)])}
          />
          <FilterSelect
            label={t('assets.status')}
            value={filter.status}
            onChange={(v) => set({ status: ASSET_STATUSES.find((x) => x === v) })}
            options={ASSET_STATUSES.map((x) => [x, te(`assetStatus.${x}`)])}
          />
          <FilterSelect
            label={t('assets.department')}
            value={filter.departmentId}
            onChange={(v) => set({ departmentId: v ? Number(v) : undefined })}
            options={departments.map((d) => [d.id, d.name])}
            isName
          />
          <FilterSelect
            label={t('assets.location')}
            value={filter.locationId}
            onChange={(v) => set({ locationId: v ? Number(v) : undefined })}
            options={locations.map((l) => [l.id, placeLabel(l)])}
            isName
          />
          <Field label={t('assets.sort.label')}>
            {(control) => (
              <select
                {...control}
                className="hn-input"
                value={sort}
                onChange={(e) =>
                  void navigate({
                    search: {
                      ...search,
                      page: 1,
                      sort: assetListQuery.shape.sort.parse(e.currentTarget.value),
                    },
                    replace: true,
                  })
                }
              >
                {(['tag', 'newest', 'warranty'] as const).map((s) => (
                  <option key={s} value={s}>
                    {t(`assets.sort.${s}`)}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </form>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-3 py-2 text-sm">
          <label
            className="flex items-center gap-2"
            title={t('assets.warrantySoonHint', { days: WARRANTY_SOON_DAYS })}
          >
            <input
              type="checkbox"
              className="size-4 accent-brand"
              checked={filter.warrantySoon ?? false}
              onChange={(e) => set({ warrantySoon: e.currentTarget.checked || undefined })}
            />
            {t('assets.warrantySoon')}
          </label>
          {Object.values(filter).some((v) => v !== undefined) && (
            <Link to="/assets" search={{}} className="text-brand-text">
              {t('filter.reset', { ns: 'tickets' })}
            </Link>
          )}
        </div>
        <FormError error={list.error} />
        <div className="hn-table-wrap" aria-busy={list.isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('field.assetTag')}</th>
                <th scope="col">{t('assets.type')}</th>
                <th scope="col">{t('assets.model')}</th>
                <th scope="col">{t('assets.status')}</th>
                <th scope="col">{t('assets.user')}</th>
                <th scope="col">{t('assets.location')}</th>
                <th scope="col">{t('field.hostname')}</th>
                <th scope="col">{t('assets.warranty')}</th>
              </tr>
            </thead>
            <tbody ref={body}>
              {list.data?.items.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap">
                    <Link
                      to="/assets/$id"
                      params={{ id: a.id }}
                      className="font-mono font-semibold text-fg"
                      translate="no"
                      data-row-link
                    >
                      {a.assetTag}
                    </Link>
                  </td>
                  <td data-label={t('assets.type')}>{te(`assetType.${a.type}`)}</td>
                  <td data-label={t('assets.model')} translate="no">
                    {a.manufacturer} {a.model}
                  </td>
                  <td data-label={t('assets.status')}>
                    <AssetStatusBadge status={a.status} />
                  </td>
                  <td data-label={t('assets.user')} translate="no">
                    {a.employeeName}
                    <span className="block text-xs text-fg-2">{a.departmentName}</span>
                  </td>
                  <td data-label={t('assets.location')} translate="no">
                    {a.location}
                  </td>
                  <td data-label={t('field.hostname')} className="font-mono text-xs" translate="no">
                    {a.hostname}
                  </td>
                  <td data-label={t('assets.warranty')} className="whitespace-nowrap tabular-nums">
                    {a.warrantyUntil}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data?.items.length === 0 && <EmptyState>{t('assets.empty')}</EmptyState>}
        {list.data && (
          <Pager
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPage={(next) => void navigate({ search: { ...search, page: next } })}
          />
        )}
      </div>
      <ImportDialog kind="assets" open={importing} onClose={() => setImporting(false)} />
    </>
  );
}
