import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from './form';

/** 고르는 즉시 적용되는 목록 조건. 빈 값은 '전체'다. */
export function FilterSelect({
  label,
  value,
  options,
  onChange,
  isName = false,
}: {
  label: string;
  value: string | number | undefined;
  options: readonly (readonly [string | number, string])[];
  onChange: (value: string) => void;
  isName?: boolean;
}) {
  const { t } = useTranslation('tickets');
  return (
    <Field label={label}>
      {(control) => (
        <select
          {...control}
          className="hn-input"
          value={value ?? ''}
          onChange={(e) => onChange(e.currentTarget.value)}
        >
          <option value="">{t('filter.any')}</option>
          {options.map(([v, text]) => (
            <option key={v} value={v} translate={isName ? 'no' : undefined}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** J·K로 목록의 제목 링크 사이를 옮긴다. 입력 중이거나 조합 키를 누른 때는 건드리지 않는다. */
export function useRowKeys(body: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = { j: 1, k: -1 }[e.key];
      if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, dialog'))
        return;
      const links = [...(body.current?.querySelectorAll<HTMLElement>('[data-row-link]') ?? [])];
      const current = links.indexOf(document.activeElement as HTMLElement);
      links[Math.max(0, Math.min(links.length - 1, current + step))]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [body]);
}
