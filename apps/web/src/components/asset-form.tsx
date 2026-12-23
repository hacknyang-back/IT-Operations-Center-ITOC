import {
  ASSET_TYPES,
  type AssetDetail,
  type AssetFields,
  type AssetType,
  NETWORK_TYPES,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { agentsQuery } from '@/lib/tickets';
import { Field, FormError } from './form';
import { DepartmentField, LocationField, selectedId } from './place-fields';

const toLines = (specs: Record<string, string>) =>
  Object.entries(specs)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
/** 콜론이 없는 줄은 값으로만 저장하지 않고 항목 이름으로 본다. */
const fromLines = (text: string) =>
  Object.fromEntries(
    text
      .split('\n')
      .map((line) => {
        const at = line.indexOf(':');
        return at < 0 ? [line.trim(), '-'] : [line.slice(0, at).trim(), line.slice(at + 1).trim()];
      })
      .filter(([k, v]) => k && v),
  ) as Record<string, string>;

export function AssetForm({
  asset,
  error,
  notice,
  pending,
  onSubmit,
  onCancel,
}: {
  asset?: AssetDetail;
  error: unknown;
  /** 저장 단추 위에 보일 안내 */
  notice?: ReactNode;
  pending: boolean;
  onSubmit: (fields: AssetFields) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('ledger');
  const { data: agents } = useQuery(agentsQuery);
  const [type, setType] = useState<AssetType>(asset?.type ?? 'LAPTOP');
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const text = (name: string) => String(form.get(name) ?? '');
        onSubmit({
          assetTag: text('assetTag'),
          type,
          manufacturer: text('manufacturer'),
          model: text('model'),
          serialNo: text('serialNo'),
          hostname: text('hostname'),
          departmentId: selectedId(form, 'departmentId'),
          locationId: selectedId(form, 'locationId'),
          acquiredOn: text('acquiredOn'),
          warrantyUntil: text('warrantyUntil'),
          notes: text('notes'),
          specs: fromLines(text('specs')),
          network: NETWORK_TYPES.includes(type)
            ? {
                role: text('role'),
                firmware: text('firmware'),
                rackPosition: text('rackPosition'),
                managerId: selectedId(form, 'managerId'),
              }
            : null,
        });
      }}
    >
      <div className="hn-grid c2">
        <Field
          label={t('field.assetTag')}
          name="assetTag"
          defaultValue={asset?.assetTag}
          className="[&_input]:font-mono"
          maxLength={50}
          autoComplete="off"
          required
        />
        <Field label={t('field.type')} required>
          {(control) => (
            <select
              {...control}
              className="hn-input"
              value={type}
              onChange={(e) =>
                setType(ASSET_TYPES.find((x) => x === e.currentTarget.value) ?? 'OTHER')
              }
            >
              {ASSET_TYPES.map((x) => (
                <option key={x} value={x}>
                  {t(`assetType.${x}`, { ns: 'enums' })}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t('field.manufacturer')}
          name="manufacturer"
          defaultValue={asset?.manufacturer}
          maxLength={100}
          required
        />
        <Field
          label={t('field.model')}
          name="model"
          defaultValue={asset?.model}
          maxLength={100}
          required
        />
        <Field
          label={t('field.serialNo')}
          name="serialNo"
          defaultValue={asset?.serialNo ?? ''}
          maxLength={100}
          autoComplete="off"
        />
        <Field
          label={t('field.hostname')}
          name="hostname"
          defaultValue={asset?.hostname ?? ''}
          maxLength={100}
          autoComplete="off"
        />
        <DepartmentField defaultValue={asset?.departmentId} />
        <LocationField defaultValue={asset?.locationId} />
        <Field
          label={t('field.acquiredOn')}
          name="acquiredOn"
          type="date"
          defaultValue={asset?.acquiredOn ?? ''}
        />
        <Field
          label={t('field.warrantyUntil')}
          name="warrantyUntil"
          type="date"
          defaultValue={asset?.warrantyUntil ?? ''}
        />
      </div>
      {NETWORK_TYPES.includes(type) && (
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-semibold">{t('form.network')}</legend>
          <div className="hn-grid c2">
            <Field
              label={t('form.networkRole')}
              name="role"
              defaultValue={asset?.network?.role}
              maxLength={100}
              required
            />
            <Field
              label={t('field.firmware')}
              name="firmware"
              defaultValue={asset?.network?.firmware ?? ''}
              maxLength={100}
            />
            <Field
              label={t('field.rackPosition')}
              name="rackPosition"
              defaultValue={asset?.network?.rackPosition ?? ''}
              maxLength={100}
            />
            <Field label={t('field.manager')}>
              {(control) => (
                <select
                  {...control}
                  key={agents ? 'ready' : 'loading'}
                  name="managerId"
                  className="hn-input"
                  defaultValue={asset?.network?.managerId ?? ''}
                >
                  <option value="">{t('form.none')}</option>
                  {/* 비활성 계정이라 목록에 없는 담당자도 그대로 둔다. 빼면 저장할 때 지워진다. */}
                  {asset?.network?.managerId &&
                    !agents?.some((a) => a.id === asset.network?.managerId) && (
                      <option value={asset.network.managerId} translate="no">
                        {asset.network.managerName}
                      </option>
                    )}
                  {agents?.map((a) => (
                    <option key={a.id} value={a.id} translate="no">
                      {a.name}
                    </option>
                  ))}
                </select>
              )}
            </Field>
          </div>
        </fieldset>
      )}
      <Field label={t('field.specs')} hint={t('form.specsHint')}>
        {(control) => (
          <textarea
            {...control}
            name="specs"
            rows={3}
            className="hn-input"
            defaultValue={asset && toLines(asset.specs)}
          />
        )}
      </Field>
      <Field label={t('field.notes')}>
        {(control) => (
          <textarea
            {...control}
            name="notes"
            rows={2}
            maxLength={2000}
            className="hn-input"
            defaultValue={asset?.notes ?? ''}
          />
        )}
      </Field>
      <FormError error={error} />
      {notice}
      <div className="flex gap-2">
        <button type="submit" className="hn-btn primary" disabled={pending}>
          {pending ? t('form.saving') : t('form.save')}
        </button>
        <button type="button" className="hn-btn ghost" onClick={onCancel}>
          {t('cancel', { ns: 'common' })}
        </button>
      </div>
    </form>
  );
}
