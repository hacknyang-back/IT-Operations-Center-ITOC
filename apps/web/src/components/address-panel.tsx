import { type AddressDetail, can, IP_STATUSES, type IpListItem } from '@itoc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useRouteContext } from '@tanstack/react-router';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { addressQuery, searchAssets } from '@/lib/ledger';
import { searchPeople } from '@/lib/tickets';
import { ChangeList } from './changes';
import { Field, FormError } from './form';
import { IpStatusBadge } from './ip-table';
import { Facts } from './panel';
import { type Option, SearchSelect } from './search-select';
import { isStale, StaleNotice } from './stale-notice';

/** 주소 하나: 현재 할당, 할당·수정·반납, 이력. 대화상자 안에 쓴다. */
export function AddressPanel({ address }: { address: string }) {
  const { data, error } = useQuery(addressQuery(address));
  return data ? <Address address={address} data={data} /> : <FormError error={error} />;
}

/** 열어 둔 양식과, 그때 본 등록 내용. ip가 null이면 새로 등록하는 중이다. */
type OpenForm = { mode: 'edit' | 'release'; ip: IpListItem | null };

function Address({ address, data }: { address: string; data: AddressDetail }) {
  const { t } = useTranslation('ledger');
  const { user } = useRouteContext({ from: '/_app' });
  const writable = can(user.role, 'network.write');
  const queryClient = useQueryClient();
  const [form, setForm] = useState<OpenForm | null>(null);
  const { ip, events } = data;
  // 등록되지 않은 주소는 바로 등록 양식을 연다.
  if (!ip && !form) setForm({ mode: 'edit', ip: null });
  const close = () => setForm(null);
  /** 방금 저장한 내용을 받은 뒤에 닫는다. 먼저 닫으면 옛 내용이 잠깐 보인다. */
  const done = () =>
    queryClient
      .fetchQuery({ ...addressQuery(address), staleTime: 0 })
      .catch(() => undefined)
      .then(close);
  const notice = form && isStale(form.ip, ip) && (
    <StaleNotice
      message={
        !form.ip
          ? t('stale.taken', { ns: 'common' })
          : !ip
            ? t('stale.gone', { ns: 'common' })
            : undefined
      }
      onRefresh={() => setForm(form.ip && ip ? { ...form, ip } : null)}
    />
  );
  const key = form?.ip ? `${form.ip.id}-${form.ip.version}` : 'new';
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
      {writable && ip && !form && (
        <div className="flex gap-2">
          <button type="button" className="hn-btn" onClick={() => setForm({ mode: 'edit', ip })}>
            {t('ip.edit')}
          </button>
          <button
            type="button"
            className="hn-btn danger"
            onClick={() => setForm({ mode: 'release', ip })}
          >
            {t('ip.release')}
          </button>
        </div>
      )}
      {writable && form?.mode === 'edit' && (
        <IpForm
          key={key}
          address={address}
          ip={form.ip}
          notice={notice}
          onDone={done}
          onCancel={close}
        />
      )}
      {writable && form?.mode === 'release' && form.ip && (
        <ReleaseForm key={key} ip={form.ip} notice={notice} onDone={done} onCancel={close} />
      )}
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
  notice,
  onDone,
  onCancel,
}: {
  address: string;
  ip: IpListItem | null;
  notice: ReactNode;
  onDone: () => Promise<void>;
  onCancel: () => void;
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
      {!save.isPending && notice}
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
          <button type="button" className="hn-btn ghost" onClick={onCancel}>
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

function ReleaseForm({
  ip,
  notice,
  onDone,
  onCancel,
}: {
  ip: IpListItem;
  notice: ReactNode;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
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
      {!release.isPending && notice}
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
        <button type="button" className="hn-btn ghost" onClick={onCancel}>
          {t('cancel', { ns: 'common' })}
        </button>
      </div>
    </form>
  );
}
