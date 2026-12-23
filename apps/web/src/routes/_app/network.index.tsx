import { can, type Vlan } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Waypoints } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/dialog';
import { EmptyState } from '@/components/empty-state';
import { useRowKeys } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { LedgerNote } from '@/components/ledger-note';
import { isStale, StaleNotice } from '@/components/stale-notice';
import { SubnetForm } from '@/components/subnet-form';
import { apiSend } from '@/lib/api';
import { subnetsQuery, vlansQuery } from '@/lib/ledger';

export const Route = createFileRoute('/_app/network/')({ component: Network });

function Network() {
  const { t } = useTranslation('ledger');
  const { user } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  const writable = can(user.role, 'network.write');
  const list = useQuery(subnetsQuery);
  const [dialog, setDialog] = useState<'subnet' | 'vlans' | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowKeys(body);
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('network.title')}</h1>
          <p className="hn-lead">{t('network.lead')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/network/ips" className="hn-btn">
            {t('network.allIps')}
          </Link>
          {writable && (
            <>
              <button type="button" className="hn-btn" onClick={() => setDialog('vlans')}>
                <Waypoints className="hn-i sm" aria-hidden />
                {t('network.vlans')}
              </button>
              <button type="button" className="hn-btn primary" onClick={() => setDialog('subnet')}>
                {t('network.newSubnet')}
              </button>
            </>
          )}
        </div>
      </div>
      <LedgerNote />
      <div className="hn-panel">
        <form
          className="flex items-end gap-2 border-b border-line p-3"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            void navigate({ to: '/network/ips', search: { q: q || undefined } });
          }}
        >
          <div className="w-full max-w-md">
            <Field
              label={t('network.searchIps')}
              name="q"
              type="search"
              placeholder={t('network.searchHint')}
              maxLength={100}
            />
          </div>
          <button type="submit" className="hn-btn">
            {t('search', { ns: 'tickets' })}
          </button>
        </form>
        <FormError error={list.error} />
        <div className="hn-table-wrap">
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('network.subnet')}</th>
                <th scope="col">{t('field.name')}</th>
                <th scope="col">VLAN</th>
                <th scope="col">{t('field.purpose')}</th>
                <th scope="col">{t('network.usage')}</th>
                <th scope="col">{t('network.free')}</th>
              </tr>
            </thead>
            <tbody ref={body}>
              {list.data?.map((s) => (
                <tr key={s.id}>
                  <td className="whitespace-nowrap">
                    <Link
                      to="/network/$id"
                      params={{ id: s.id }}
                      className="font-mono font-semibold text-fg"
                      translate="no"
                      data-row-link
                    >
                      {s.cidr}
                    </Link>
                  </td>
                  <td data-label={t('field.name')} translate="no">
                    {s.name}
                  </td>
                  <td data-label="VLAN" translate="no">
                    {s.vlanNo !== null && `${s.vlanNo} ${s.vlanName}`}
                  </td>
                  <td data-label={t('field.purpose')} translate="no">
                    {s.purpose}
                  </td>
                  <td data-label={t('network.usage')}>
                    <Usage used={s.usable - s.free} usable={s.usable} />
                  </td>
                  <td data-label={t('network.free')} className="tabular-nums">
                    {s.free.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data?.length === 0 && <EmptyState>{t('network.emptySubnets')}</EmptyState>}
      </div>
      <Dialog
        open={dialog === 'subnet'}
        title={t('network.newSubnet')}
        onClose={() => setDialog(null)}
      >
        <SubnetForm onDone={() => setDialog(null)} />
      </Dialog>
      <Dialog open={dialog === 'vlans'} title={t('network.vlans')} onClose={() => setDialog(null)}>
        <Vlans />
      </Dialog>
    </>
  );
}

function Usage({ used, usable }: { used: number; usable: number }) {
  const { t } = useTranslation('ledger');
  return (
    <span className="inline-flex items-center gap-2">
      <span className="h-1.5 w-24 overflow-hidden rounded-sm bg-muted" aria-hidden>
        <span
          className="block h-full bg-brand"
          style={{ width: `${Math.min(100, (used / usable) * 100)}%` }}
        />
      </span>
      <span className="whitespace-nowrap tabular-nums">
        {t('network.usageOf', { used: used.toLocaleString(), usable: usable.toLocaleString() })}
      </span>
    </span>
  );
}

function Vlans() {
  const { t } = useTranslation('ledger');
  const { data: vlans = [] } = useQuery(vlansQuery);
  const [editing, setEditing] = useState<Vlan | null>(null);
  const latest = editing && vlans.find((v) => v.id === editing.id);
  const remove = useMutation({
    mutationFn: (v: Vlan) => apiSend('POST', `/api/vlans/${v.id}/delete`, { version: v.version }),
  });
  return (
    <div className="grid gap-5">
      <FormError error={remove.error} />
      <ul className="m-0 grid max-h-72 list-none gap-1 overflow-auto p-0 text-sm">
        {vlans.map((v) => (
          <li key={v.id} className="flex items-center gap-2">
            <b className="w-12 font-mono" translate="no">
              {v.vlanNo}
            </b>
            <span className="min-w-0 flex-1" translate="no">
              {v.name}
              {v.description && <span className="block text-xs text-fg-2">{v.description}</span>}
            </span>
            <span className="whitespace-nowrap text-xs text-fg-2">
              {t('network.subnetCount', { count: v.subnetCount })}
            </span>
            <button
              type="button"
              className="hn-btn ghost sm"
              aria-label={`VLAN ${v.vlanNo} ${t('network.editVlan')}`}
              onClick={() => setEditing(v)}
            >
              {t('network.editVlan')}
            </button>
            <button
              type="button"
              className="hn-btn ghost sm"
              aria-label={`VLAN ${v.vlanNo} ${t('network.deleteVlan')}`}
              disabled={v.subnetCount > 0 || remove.isPending}
              onClick={() => remove.mutate(v)}
            >
              {t('network.deleteVlan')}
            </button>
          </li>
        ))}
      </ul>
      {latest && isStale(editing, latest) && <StaleNotice onRefresh={() => setEditing(latest)} />}
      <VlanForm
        key={editing ? `${editing.id}-${editing.version}` : 'new'}
        vlan={editing}
        // 저장하는 사이에 다른 VLAN을 열었으면 그 양식은 닫지 않는다.
        onDone={() => setEditing((now) => (now === editing ? null : now))}
      />
    </div>
  );
}

function VlanForm({ vlan, onDone }: { vlan: Vlan | null; onDone: () => void }) {
  const { t } = useTranslation('ledger');
  const save = useMutation({
    mutationFn: (form: HTMLFormElement) => {
      const body = Object.fromEntries(new FormData(form));
      return vlan
        ? apiSend('PATCH', `/api/vlans/${vlan.id}`, { ...body, version: vlan.version })
        : apiSend('POST', '/api/vlans', body);
    },
    onSuccess: (_, form) => {
      form.reset();
      onDone();
    },
  });
  return (
    <form
      className="grid gap-3 border-t border-line pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate(e.currentTarget);
      }}
    >
      <div className="grid grid-cols-[7rem_1fr] gap-2">
        <Field
          label={t('field.vlanNo')}
          name="vlanNo"
          type="number"
          min={1}
          max={4094}
          defaultValue={vlan?.vlanNo}
          required
        />
        <Field
          label={t('field.name')}
          name="name"
          defaultValue={vlan?.name}
          maxLength={100}
          required
        />
      </div>
      <Field
        label={t('field.description')}
        name="description"
        defaultValue={vlan?.description ?? ''}
        maxLength={500}
      />
      <FormError error={save.error} />
      <div className="flex gap-2">
        <button type="submit" className="hn-btn primary" disabled={save.isPending}>
          {vlan ? t('form.save') : t('network.addVlan')}
        </button>
        {vlan && (
          <button type="button" className="hn-btn ghost" onClick={onDone}>
            {t('cancel', { ns: 'common' })}
          </button>
        )}
      </div>
    </form>
  );
}
