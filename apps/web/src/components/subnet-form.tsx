import type { SubnetDetail, SubnetFields } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { vlansQuery } from '@/lib/ledger';
import { Field, FormError } from './form';
import { LocationField, selectedId } from './place-fields';
import { StaleNotice, usePinned } from './stale-notice';

export function SubnetForm({
  subnet: latest,
  onDone,
}: {
  subnet?: SubnetDetail;
  onDone: () => void;
}) {
  const { t } = useTranslation('ledger');
  const { base: subnet, stale, refresh } = usePinned(latest);
  const { data: vlans } = useQuery(vlansQuery);
  const save = useMutation({
    mutationFn: (fields: SubnetFields) =>
      subnet
        ? apiSend('PATCH', `/api/subnets/${subnet.id}`, { ...fields, version: subnet.version })
        : apiSend('POST', '/api/subnets', fields),
    onSuccess: onDone,
  });
  return (
    <form
      key={subnet?.version}
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const text = (name: string) => String(form.get(name) ?? '').trim();
        save.mutate({
          cidr: text('cidr'),
          name: text('name'),
          vlanId: selectedId(form, 'vlanId'),
          gateway: text('gateway'),
          dnsServers: text('dnsServers')
            .split(/[\s,]+/)
            .filter(Boolean),
          locationId: selectedId(form, 'locationId'),
          purpose: text('purpose'),
        });
      }}
    >
      <div className="hn-grid c2">
        <Field
          label={t('network.cidr')}
          hint={t('network.cidrHint')}
          name="cidr"
          defaultValue={subnet?.cidr}
          className="[&_input]:font-mono"
          pattern="\s*(\d{1,3}\.){3}\d{1,3}/\d{1,2}\s*"
          autoComplete="off"
          required
        />
        <Field
          label={t('field.name')}
          name="name"
          defaultValue={subnet?.name}
          maxLength={100}
          required
        />
        <Field label="VLAN">
          {(control) => (
            <select
              {...control}
              key={vlans ? 'ready' : 'loading'}
              name="vlanId"
              className="hn-input"
              defaultValue={subnet?.vlanId ?? ''}
            >
              <option value="">{t('form.none')}</option>
              {vlans?.map((v) => (
                <option key={v.id} value={v.id} translate="no">
                  {v.vlanNo} {v.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t('field.gateway')}
          name="gateway"
          defaultValue={subnet?.gateway ?? ''}
          className="[&_input]:font-mono"
          pattern="(\d{1,3}\.){3}\d{1,3}"
          autoComplete="off"
        />
        <Field
          label={t('field.dnsServers')}
          hint={t('network.dnsHint')}
          name="dnsServers"
          defaultValue={subnet?.dnsServers.join(', ')}
          className="[&_input]:font-mono"
          autoComplete="off"
        />
        <LocationField defaultValue={subnet?.locationId} />
        <Field
          label={t('field.purpose')}
          name="purpose"
          defaultValue={subnet?.purpose ?? ''}
          maxLength={100}
        />
      </div>
      <FormError error={save.error} />
      {stale && !save.isPending && (
        <StaleNotice
          onRefresh={() => {
            save.reset();
            refresh();
          }}
        />
      )}
      <button type="submit" className="hn-btn primary justify-self-start" disabled={save.isPending}>
        {save.isPending ? t('form.saving') : t('form.save')}
      </button>
    </form>
  );
}
