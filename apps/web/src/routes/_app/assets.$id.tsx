import {
  ASSET_STATUSES,
  type AssetStatus,
  type AssetDetail,
  type AssetFields,
  can,
  id as idSchema,
  type returnAssetRequest,
} from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { ArrowLeftRight, Info, Network, Ticket, Users } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { AssetStatusBadge } from '@/components/asset-badge';
import { AssetForm } from '@/components/asset-form';
import { AddressLink } from '@/components/address-link';
import { Changes } from '@/components/changes';
import { Dialog } from '@/components/dialog';
import { Field, FormError } from '@/components/form';
import { Facts, NAME, Panel } from '@/components/panel';
import { DepartmentField, LocationField, selectedId } from '@/components/place-fields';
import { type Option, SearchSelect } from '@/components/search-select';
import { StaleNotice, usePinned } from '@/components/stale-notice';
import { StatusBadge, Time } from '@/components/ticket-bits';
import { apiSend } from '@/lib/api';
import { assetQuery } from '@/lib/ledger';
import { searchPeople, ticketsQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/assets/$id')({
  params: {
    parse: ({ id }) => ({ id: idSchema.safeParse(id).data ?? 0 }),
    stringify: ({ id }) => ({ id: String(id) }),
  },
  beforeLoad: ({ params }) => {
    if (!params.id) throw notFound();
  },
  component: AssetPage,
});

function AssetPage() {
  const { id } = Route.useParams();
  const { data, error } = useQuery(assetQuery(id));
  return (
    <>
      <FormError error={error} />
      {data && <Detail key={id} asset={data} />}
    </>
  );
}

const name = (value: string | null | undefined) => value && <span translate="no">{value}</span>;

function Detail({ asset }: { asset: AssetDetail }) {
  const { t } = useTranslation('ledger');
  const { user } = Route.useRouteContext();
  const writable = can(user.role, 'asset.write');
  const [editing, setEditing] = useState(false);
  const { network } = asset;
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">{t(`assetType.${asset.type}`, { ns: 'enums' })}</p>
          <h1 className="hn-h1 font-mono" translate="no">
            {asset.assetTag}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <AssetStatusBadge status={asset.status} />
            <span translate="no">
              {asset.manufacturer} {asset.model}
            </span>
          </div>
        </div>
        {writable && !editing && (
          <button type="button" className="hn-btn" onClick={() => setEditing(true)}>
            {t('assets.edit')}
          </button>
        )}
      </div>
      <div className="hn-grid main-side">
        <div className="hn-grid">
          <Panel title={t('detail.info')} icon={Info}>
            {editing ? (
              <EditAsset asset={asset} onDone={() => setEditing(false)} />
            ) : (
              <Facts
                items={[
                  [t('field.manufacturer'), name(asset.manufacturer)],
                  [t('field.model'), name(asset.model)],
                  [t('field.serialNo'), name(asset.serialNo)],
                  [t('field.hostname'), name(asset.hostname)],
                  [t('field.department'), name(asset.departmentName)],
                  [t('field.location'), name(asset.location)],
                  [t('field.acquiredOn'), asset.acquiredOn],
                  [t('field.warrantyUntil'), asset.warrantyUntil],
                  [t('field.retiredOn'), asset.retiredOn],
                  [t('field.role'), name(network?.role)],
                  [t('field.firmware'), name(network?.firmware)],
                  [t('field.rackPosition'), name(network?.rackPosition)],
                  [t('field.manager'), name(network?.managerName)],
                  [
                    t('field.specs'),
                    Object.entries(asset.specs).map(([k, v]) => (
                      <span key={k} className="block" translate="no">
                        {k}: {v}
                      </span>
                    )),
                  ],
                  [t('field.notes'), name(asset.notes)],
                ]}
              />
            )}
          </Panel>
          <Assignments asset={asset} />
          <Changes changes={asset.changes} />
        </div>
        <div className="hn-grid">
          {/* 고치는 동안에는 숨긴다. 내가 지급해도 version이 올라 편집 중인 내용을 저장할 수 없게 된다. */}
          <Assignment asset={asset} writable={writable && !editing} />
          <Panel title={t('detail.ips')} icon={Network}>
            {asset.ips.length === 0 && <p className="text-sm text-fg-2">{t('detail.noIps')}</p>}
            <ul className="m-0 grid list-none gap-2 p-0 text-sm">
              {asset.ips.map((ip) => (
                <li key={ip.id}>
                  <AddressLink ip={ip} />{' '}
                  <span className="hn-badge">{t(`ipStatus.${ip.status}`, { ns: 'enums' })}</span>
                  <span className="block text-fg-2" translate="no">
                    {ip.subnetName} ({ip.subnetCidr})
                    {ip.vlanNo !== null && ` · VLAN ${ip.vlanNo} ${ip.vlanName}`}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-fg-2">{t('detail.ledgerNote')}</p>
          </Panel>
          <Tickets assetId={asset.id} />
        </div>
      </div>
    </>
  );
}

function EditAsset({ asset, onDone }: { asset: AssetDetail; onDone: () => void }) {
  const { base, stale, refresh } = usePinned(asset);
  const save = useMutation({
    mutationFn: (fields: AssetFields) =>
      apiSend('PATCH', `/api/assets/${base.id}`, { ...fields, version: base.version }),
    onSuccess: onDone,
  });
  return (
    <AssetForm
      key={base.version}
      asset={base}
      error={save.error}
      notice={
        stale &&
        !save.isPending && (
          <StaleNotice
            onRefresh={() => {
              save.reset();
              refresh();
            }}
          />
        )
      }
      pending={save.isPending}
      onSubmit={(fields) => save.mutate(fields)}
      onCancel={onDone}
    />
  );
}

type Action = 'assign' | 'return' | 'status';

function Assignment({ asset, writable }: { asset: AssetDetail; writable: boolean }) {
  const { t } = useTranslation('ledger');
  const [action, setAction] = useState<Action | null>(null);
  const [employee, setEmployee] = useState<Option | null>(null);
  const [status, setStatus] = useState('');
  /** 창을 열 때 본 장비. 그 뒤에 바뀌었으면 알리고, 확인하기 전에는 서버가 거부한다. */
  const { base, stale, refresh } = usePinned(asset);
  const open = asset.assignments.find((a) => a.returnedAt === null);
  const run = useMutation({
    mutationFn: ({ path, ...body }: { path: Action } & Record<string, unknown>) =>
      apiSend('POST', `/api/assets/${asset.id}/${path}`, { ...body, version: base.version }),
    onSuccess: () => {
      setAction(null);
      setEmployee(null);
    },
  });
  const holder = open && (open.employeeName ?? open.departmentName ?? open.location);
  const title = {
    assign: t('detail.assign'),
    return: t('detail.return'),
    status: t('detail.changeStatus'),
  };
  const start = (next: Action) => {
    run.reset();
    refresh();
    setStatus(next === 'return' ? 'SPARE' : '');
    setAction(next);
  };
  // 예비·폐기는 회수한 뒤에만 고를 수 있다. 서버도 같은 규칙으로 거부한다.
  const statuses: readonly AssetStatus[] =
    action === 'return'
      ? ['SPARE', 'REPAIR', 'RETIRED', 'LOST']
      : ASSET_STATUSES.filter(
          (s) => s !== asset.status && !(open && (s === 'SPARE' || s === 'RETIRED')),
        );
  return (
    <Panel title={t('detail.assignment')} icon={ArrowLeftRight}>
      <p className="text-sm">
        {open ? (
          open.employeeName ? (
            <b>
              <Trans
                t={t}
                i18nKey="detail.assignedTo"
                values={{ name: open.employeeName }}
                components={NAME}
              />
            </b>
          ) : (
            <b>{t('detail.installed')}</b>
          )
        ) : (
          <span className="text-fg-2">{t('detail.notAssigned')}</span>
        )}
        {open && (
          <span className="block text-fg-2">
            <span translate="no">
              {[open.employeeNo, open.departmentName, open.location].filter(Boolean).join(' · ')}
            </span>{' '}
            <Time value={open.assignedAt} />
          </span>
        )}
      </p>
      {writable && (
        <div className="mt-3 flex flex-wrap gap-2">
          {open ? (
            <button type="button" className="hn-btn primary" onClick={() => start('return')}>
              {title.return}
            </button>
          ) : (
            ['SPARE', 'IN_USE'].includes(asset.status) && (
              <button type="button" className="hn-btn primary" onClick={() => start('assign')}>
                {title.assign}
              </button>
            )
          )}
          <button type="button" className="hn-btn" onClick={() => start('status')}>
            {title.status}
          </button>
        </div>
      )}
      <Dialog
        open={action !== null}
        title={action ? title[action] : ''}
        onClose={() => setAction(null)}
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const text = (key: string) => String(form.get(key) ?? '');
            if (action === 'assign')
              run.mutate({
                path: 'assign',
                employeeId: employee?.id ?? null,
                departmentId: selectedId(form, 'departmentId'),
                locationId: selectedId(form, 'locationId'),
                note: text('note'),
              });
            if (action === 'return')
              run.mutate({
                path: 'return',
                status: text('status') as z.infer<typeof returnAssetRequest>['status'],
                locationId: selectedId(form, 'locationId'),
                note: text('note'),
              });
            if (action === 'status')
              run.mutate({ path: 'status', status: text('status'), reason: text('note') });
          }}
        >
          {action === 'assign' && (
            <>
              <SearchSelect
                label={t('detail.employee')}
                hint={t('detail.employeeHint')}
                value={employee}
                onChange={setEmployee}
                queryKey={['people']}
                search={searchPeople}
              />
              <DepartmentField hint={t('detail.placeHint')} />
              <LocationField hint={t('detail.placeHint')} />
            </>
          )}
          {(action === 'return' || action === 'status') && (
            <Field
              label={action === 'return' ? t('detail.returnStatus') : t('field.status')}
              required
            >
              {(control) => (
                <select
                  {...control}
                  name="status"
                  className="hn-input"
                  required
                  // 고른 뒤에 고를 수 없는 상태가 되면 다른 값으로 바꾸지 않고 다시 고르게 한다.
                  value={statuses.some((s) => s === status) ? status : ''}
                  onChange={(e) => setStatus(e.currentTarget.value)}
                >
                  <option value="">{t('select', { ns: 'common' })}</option>
                  {statuses.map((s) => (
                    <option key={s} value={s}>
                      {t(`assetStatus.${s}`, { ns: 'enums' })}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          )}
          {action === 'return' && <LocationField label={t('detail.returnLocation')} />}
          <Field
            label={action === 'status' ? t('detail.reason') : t('detail.note')}
            name="note"
            maxLength={500}
          />

          <FormError error={run.error} />
          {stale && !run.isPending && (
            <StaleNotice
              action={t('stale.continue', { ns: 'common' })}
              onRefresh={() => {
                run.reset();
                refresh();
              }}
            >
              <AssetStatusBadge status={asset.status} />
              {holder && <span translate="no">{holder}</span>}
            </StaleNotice>
          )}
          <button type="submit" className="hn-btn primary" disabled={run.isPending}>
            {action && title[action]}
          </button>
        </form>
      </Dialog>
    </Panel>
  );
}

function Assignments({ asset }: { asset: AssetDetail }) {
  const { t } = useTranslation('ledger');
  return (
    <Panel title={t('detail.assignments')} icon={Users}>
      {asset.assignments.length === 0 && (
        <p className="text-sm text-fg-2">{t('detail.noAssignments')}</p>
      )}
      <ol className="m-0 grid list-none gap-3 p-0 text-sm">
        {asset.assignments.map((a) => (
          <li key={a.id} className="border-l-2 border-line-strong pl-3">
            <p translate="no">
              <b>{a.employeeName ?? a.departmentName ?? a.location}</b>{' '}
              <span className="text-fg-2">
                {[a.employeeNo, a.employeeName && a.departmentName, a.location]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </p>
            <p className="flex flex-wrap items-center gap-x-2 text-fg-2">
              <Time value={a.assignedAt} /> –{' '}
              {a.returnedAt ? (
                <Time value={a.returnedAt} />
              ) : (
                <span className="hn-badge ok">{t('detail.inUse')}</span>
              )}
              <span>
                <Trans
                  t={t}
                  i18nKey="detail.assignedBy"
                  values={{ name: a.assignedByName }}
                  components={NAME}
                />
              </span>
              {a.returnedByName && (
                <span>
                  <Trans
                    t={t}
                    i18nKey="detail.returnedBy"
                    values={{ name: a.returnedByName }}
                    components={NAME}
                  />
                </span>
              )}
            </p>
            {a.note && <p translate="no">{a.note}</p>}
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Tickets({ assetId }: { assetId: number }) {
  const { t } = useTranslation('ledger');
  const { data } = useQuery(ticketsQuery({ assetId, page: 1, pageSize: 10, sort: 'newest' }));
  return (
    <Panel title={t('detail.tickets')} icon={Ticket}>
      {data?.total === 0 && <p className="text-sm text-fg-2">{t('detail.noTickets')}</p>}
      <ul className="m-0 grid list-none gap-2 p-0 text-sm">
        {data?.items.map((ticket) => (
          <li key={ticket.id} className="flex flex-wrap items-center gap-2">
            <StatusBadge status={ticket.status} />
            <Link
              to="/tickets/$id"
              params={{ id: ticket.id }}
              className="min-w-0 text-brand-text"
              translate="no"
            >
              {ticket.title}
            </Link>
            <Time value={ticket.createdAt} />
          </li>
        ))}
      </ul>
      {data && data.total > data.items.length && (
        <Link to="/tickets" search={{ assetId }} className="mt-3 inline-block text-brand-text">
          {t('detail.allTickets')} ({data.total})
        </Link>
      )}
    </Panel>
  );
}
