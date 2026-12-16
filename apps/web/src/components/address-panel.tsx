import { can, IP_STATUSES, type IpListItem } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Link, useRouteContext } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { addressQuery, searchAssets } from '@/lib/ledger';
import { searchPeople } from '@/lib/tickets';
import { ChangeList } from './changes';
import { Field, FormError } from './form';
import { IpStatusBadge } from './ip-table';
import { Facts } from './panel';
import { type Option, SearchSelect } from './search-select';

/** 주소 하나: 현재 할당, 할당·수정·반납, 이력. 대화상자 안에 쓴다. */
export function AddressPanel({ address }: { address: string }) {
  const { t } = useTranslation('ledger');
  const { user } = useRouteContext({ from: '/_app' });
  const writable = can(user.role, 'network.write');
  const { data, error } = useQuery(addressQuery(address));
  const [mode, setMode] = useState<'edit' | 'release' | null>(null);
  if (!data) return <FormError error={error} />;
  const { ip, events } = data;
  const done = () => setMode(null);
  return (
    <div className="grid gap-5">
      {ip ? (
        <Facts
          items={[
            [t('field.status'), <IpStatusBadge key="status" status={ip.status} />],
            [t('field.hostname'), ip.hostname && <span translate="no">{ip.hostname}</span>],
            [
              t('field.asset'),
              ip.assetId && (
                <Link
                  to="/assets/$id"
                  params={{ id: ip.assetId }}
                  className="text-brand-text"
                  translate="no"
                >
                  {ip.assetTag}
                </Link>
              ),
            ],
            [
              t('field.user'),
              ip.employeeName && (
                <span translate="no">
                  {ip.employeeName} ({ip.employeeNo})
                </span>
              ),
            ],
            [
              t('field.macAddress'),
              ip.macAddress && (
                <span className="font-mono" translate="no">
                  {ip.macAddress}
                </span>
              ),
            ],
            [t('field.purpose'), ip.purpose && <span translate="no">{ip.purpose}</span>],
            [t('field.notes'), ip.note && <span translate="no">{ip.note}</span>],
          ]}
        />
      ) : (
        <p className="text-sm">{t('ip.unregistered')}</p>
      )}
      {writable && ip && mode === null && (
        <div className="flex gap-2">
          <button type="button" className="hn-btn" onClick={() => setMode('edit')}>
            {t('ip.edit')}
          </button>
          <button type="button" className="hn-btn danger" onClick={() => setMode('release')}>
            {t('ip.release')}
          </button>
        </div>
      )}
      {writable && (!ip || mode === 'edit') && (
        <IpForm key={ip?.version ?? 'new'} address={address} ip={ip} onDone={done} />
      )}
      {ip && mode === 'release' && <ReleaseForm ip={ip} onDone={done} />}
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t('ip.history')}</h3>
        {events.length === 0 ? (
          <p className="text-sm text-fg-2">{t('ip.noHistory')}</p>
        ) : (
          <ChangeList changes={events} />
        )}
      </section>
    </div>
  );
}

function IpForm({
  address,
  ip,
  onDone,
}: {
  address: string;
  ip: IpListItem | null;
  onDone: () => void;
}) {
  const { t } = useTranslation('ledger');
  const [asset, setAsset] = useState<Option | null>(
    ip?.assetId && ip.assetTag ? { id: ip.assetId, label: ip.assetTag } : null,
  );
  const [employee, setEmployee] = useState<Option | null>(
    ip?.employeeId && ip.employeeName
      ? { id: ip.employeeId, label: ip.employeeName, detail: ip.employeeNo }
      : null,
  );
  const save = useMutation({
    mutationFn: (body: object) =>
      ip
        ? apiSend('PATCH', `/api/ips/${ip.id}`, { ...body, version: ip.version })
        : apiSend('POST', '/api/ips', { ...body, address }),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate({
          ...Object.fromEntries(new FormData(e.currentTarget)),
          assetId: asset?.id ?? null,
          employeeId: employee?.id ?? null,
        });
      }}
    >
      <div className="hn-grid c2">
        <Field label={t('field.status')} required>
          {(control) => (
            <select
              {...control}
              name="status"
              className="hn-input"
              defaultValue={ip?.status ?? 'ASSIGNED'}
            >
              {IP_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`ipStatus.${s}`, { ns: 'enums' })}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t('field.hostname')}
          name="hostname"
          defaultValue={ip?.hostname ?? ''}
          maxLength={100}
          autoComplete="off"
        />
      </div>
      <SearchSelect
        label={t('ip.asset')}
        hint={t('ip.assetHint')}
        value={asset}
        onChange={setAsset}
        queryKey={['asset-search']}
        search={searchAssets}
      />
      <SearchSelect
        label={t('ip.employee')}
        hint={t('ip.employeeHint')}
        value={employee}
        onChange={setEmployee}
        queryKey={['people']}
        search={searchPeople}
      />
      <div className="hn-grid c2">
        <Field
          label={t('field.macAddress')}
          name="macAddress"
          defaultValue={ip?.macAddress ?? ''}
          placeholder="aa:bb:cc:dd:ee:ff"
          className="[&_input]:font-mono"
          pattern="\s*([0-9a-fA-F]{2}[:\-]?){5}[0-9a-fA-F]{2}\s*|([0-9a-fA-F]{4}\.){2}[0-9a-fA-F]{4}"
          autoComplete="off"
        />
        <Field
          label={t('field.purpose')}
          name="purpose"
          defaultValue={ip?.purpose ?? ''}
          maxLength={100}
        />
        <Field label={t('field.notes')} name="note" defaultValue={ip?.note ?? ''} maxLength={500} />
        <TicketNoField />
      </div>
      <FormError error={save.error} />
      <div className="flex gap-2">
        <button type="submit" className="hn-btn primary" disabled={save.isPending}>
          {save.isPending ? t('form.saving') : ip ? t('form.save') : t('ip.assign')}
        </button>
        {ip && (
          <button type="button" className="hn-btn ghost" onClick={onDone}>
            {t('cancel', { ns: 'common' })}
          </button>
        )}
      </div>
    </form>
  );
}

function TicketNoField() {
  const { t } = useTranslation('ledger');
  return (
    <Field
      label={t('ip.ticketNo')}
      hint={t('ip.ticketHint')}
      name="ticketNo"
      className="[&_input]:font-mono"
      maxLength={30}
      autoComplete="off"
    />
  );
}

function ReleaseForm({ ip, onDone }: { ip: IpListItem; onDone: () => void }) {
  const { t } = useTranslation('ledger');
  const release = useMutation({
    mutationFn: (body: object) =>
      apiSend('POST', `/api/ips/${ip.id}/release`, { ...body, version: ip.version }),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        release.mutate(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      <p className="hn-guard warn text-sm">{t('ip.releaseLead')}</p>
      <div className="hn-grid c2">
        <Field label={t('detail.reason')} name="note" maxLength={500} />
        <TicketNoField />
      </div>
      <FormError error={release.error} />
      <div className="flex gap-2">
        <button type="submit" className="hn-btn danger" disabled={release.isPending}>
          {t('ip.release')}
        </button>
        <button type="button" className="hn-btn ghost" onClick={onDone}>
          {t('cancel', { ns: 'common' })}
        </button>
      </div>
    </form>
  );
}
