import { type QueryKey, useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FormError } from './form';

export interface Option {
  id: number;
  label: string;
  detail?: string | null;
}

/** 수백 건 중 하나를 검색해 고른다(직원·장비). 결과는 버튼이라 키보드로도 고를 수 있다. */
export function SearchSelect({
  label,
  hint,
  value,
  onChange,
  queryKey,
  search,
}: {
  label: string;
  hint?: string;
  value: Option | null;
  onChange: (option: Option | null) => void;
  queryKey: QueryKey;
  search: (q: string) => Promise<Option[]>;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(timer);
  }, [text]);
  const result = useQuery({
    queryKey: [...queryKey, q],
    queryFn: () => search(q),
    enabled: q !== '',
  });

  if (value) {
    return (
      <div className="grid gap-1.5">
        <span className="text-sm font-semibold">{label}</span>
        <span className="flex min-w-0 items-center gap-2">
          <b translate="no">{value.label}</b>
          <span className="truncate text-sm text-fg-2" translate="no">
            {value.detail}
          </span>
          <button
            type="button"
            className="hn-btn ghost icon sm"
            aria-label={t('remove', { name: value.label })}
            onClick={() => onChange(null)}
          >
            <X className="hn-i sm" />
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="grid gap-2">
      <Field
        label={label}
        hint={hint}
        type="search"
        autoComplete="off"
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        // 검색어에서 Enter를 눌러도 바깥 양식이 제출되지 않게 한다.
        onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()}
      />
      <FormError error={result.error} />
      {q !== '' && result.data && (
        <ul className="m-0 max-h-56 list-none overflow-auto rounded-md border border-line p-0">
          {result.data.length === 0 && (
            <li className="px-3 py-2 text-sm text-fg-2" role="status">
              {t('noResults')}
            </li>
          )}
          {result.data.map((option) => (
            <li key={option.id}>
              <button
                type="button"
                className="flex w-full min-w-0 cursor-pointer gap-2 px-3 py-2 text-left text-sm hover:bg-hover"
                translate="no"
                onClick={() => {
                  onChange(option);
                  setText('');
                }}
              >
                <b>{option.label}</b>
                <span className="truncate text-fg-2">{option.detail}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
