import { Paperclip, X } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ACCEPT, type FailedFile } from '@/lib/files';
import { formatBytes } from '@/lib/format';

/** 파일을 골라 두는 칸. 실제 전송은 저장할 때 한다. */
export function FileField({
  label,
  hint,
  files,
  onChange,
  accept = ACCEPT,
  multiple = true,
}: {
  label: string;
  hint?: string;
  files: readonly File[];
  onChange: (files: File[]) => void;
  accept?: string;
  multiple?: boolean;
}) {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <span id={`${id}-label`} className="text-sm font-semibold">
        {label}
      </span>
      <div className="relative">
        {/* 브라우저 언어로 나오는 기본 버튼 대신 화면 언어를 따르는 버튼을 보인다. */}
        <input
          id={id}
          type="file"
          multiple={multiple}
          accept={accept}
          className="peer sr-only"
          aria-labelledby={`${id}-label`}
          aria-describedby={hint && `${id}-hint`}
          onChange={(e) => {
            onChange([...(multiple ? files : []), ...(e.currentTarget.files ?? [])]);
            e.currentTarget.value = ''; // 같은 파일을 다시 고를 수 있게
          }}
        />
        <label
          htmlFor={id}
          className="hn-btn sm cursor-pointer peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-brand"
        >
          <Paperclip className="hn-i sm" aria-hidden />
          {t('chooseFiles')}
        </label>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-fg-2">
          {hint}
        </p>
      )}
      {files.length > 0 && (
        <ul className="m-0 grid list-none gap-1 p-0">
          {files.map((file, i) => (
            <li key={`${file.name}-${i}`} className="flex items-center gap-2 text-sm">
              <Paperclip className="hn-i sm" aria-hidden />
              <span className="min-w-0 truncate" translate="no">
                {file.name}
              </span>
              <span className="whitespace-nowrap text-xs text-fg-2">{formatBytes(file.size)}</span>
              <button
                type="button"
                className="hn-btn ghost icon sm"
                aria-label={t('remove', { name: file.name })}
                onClick={() => onChange(files.filter((_, n) => n !== i))}
              >
                <X className="hn-i sm" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function FailedFiles({ files }: { files: readonly FailedFile[] }) {
  if (files.length === 0) return null;
  return (
    <ul role="alert" className="m-0 grid gap-1 pl-5 text-sm">
      {files.map((f) => (
        <li key={f.name}>
          <span translate="no">{f.name}</span> — {f.reason}
        </li>
      ))}
    </ul>
  );
}
