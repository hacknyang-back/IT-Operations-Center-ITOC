import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { locationsQuery, placeLabel } from '@/lib/ledger';
import { departmentsQuery } from '@/lib/tickets';
import { Field } from './form';

/** 부서·위치 선택 상자. 값은 FormData의 departmentId·locationId로 읽는다. */
export function DepartmentField({
  defaultValue,
  hint,
}: {
  defaultValue?: number | null;
  hint?: string;
}) {
  const { t } = useTranslation('ledger');
  const { data } = useQuery(departmentsQuery);
  return (
    <PlaceSelect
      label={t('field.department')}
      hint={hint}
      name="departmentId"
      defaultValue={defaultValue}
      options={data?.map((d) => [d.id, d.name])}
    />
  );
}

export function LocationField({
  defaultValue,
  hint,
  label,
}: {
  defaultValue?: number | null;
  hint?: string;
  label?: string;
}) {
  const { t } = useTranslation('ledger');
  const { data } = useQuery(locationsQuery);
  return (
    <PlaceSelect
      label={label ?? t('field.location')}
      hint={hint}
      name="locationId"
      defaultValue={defaultValue}
      options={data?.map((l) => [l.id, placeLabel(l)])}
    />
  );
}

function PlaceSelect({
  label,
  hint,
  name,
  defaultValue,
  options,
}: {
  label: string;
  hint?: string;
  name: string;
  defaultValue?: number | null;
  options?: [number, string][];
}) {
  const { t } = useTranslation('ledger');
  return (
    <Field label={label} hint={hint}>
      {(control) => (
        <select
          {...control}
          // 목록이 나중에 도착하면 기본값을 다시 적용한다.
          key={options ? 'ready' : 'loading'}
          name={name}
          className="hn-input"
          defaultValue={defaultValue ?? ''}
        >
          <option value="">{t('form.none')}</option>
          {options?.map(([id, text]) => (
            <option key={id} value={id} translate="no">
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** 선택하지 않았으면 null */
export const selectedId = (form: FormData, name: string) => Number(form.get(name)) || null;
