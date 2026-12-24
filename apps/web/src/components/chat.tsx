import { isPhoto, MAX_ATTACHMENTS } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Lock,
  Trash2,
} from 'lucide-react';
import {
  type ReactNode,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { apiSend, isSessionError } from '@/lib/api';
import { useDraft } from '@/lib/drafts';
import { uploadFiles } from '@/lib/files';
import { formatBytes } from '@/lib/format';
import { Dialog } from './dialog';
import { FailedFiles, FileField } from './file-field';
import { Field, FormError } from './form';
import { Time } from './ticket-bits';

export interface ChatItem {
  key: string;
  at: Date;
  /** left: 상대, right: 우리 쪽, memo: 직원에게 보이지 않는 메모, note: 상태 변화 */
  side: 'left' | 'right' | 'memo' | 'note';
  name: string;
  /** 사람 이름이면 자동 번역하지 않는다. */
  isName: boolean;
  /** 화면이 쓴 문장 */
  text?: string | null;
  /** 사람이 쓴 글 */
  body?: string | null;
  file?: { name: string; sizeBytes: number; url: string };
  /** 내가 쓴 것이면 지우는 주소 */
  remove?: string;
}

/** 시간순 대화. 사진은 그 자리에서 보이고 누르면 크게 본다. 직원 화면과 IT팀 화면이 함께 쓴다. */
export function Thread({
  items,
  label,
  empty,
  onSeen,
}: {
  items: readonly ChatItem[];
  label: string;
  empty: string;
  /** 마지막 말이 실제로 화면에 보였을 때 그 시각을 알린다. 바뀌지 않는 함수를 넘긴다. */
  onSeen?: (at: Date) => void;
}) {
  const { t } = useTranslation('chat');
  const box = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);
  /** 맨 아래를 보고 있으면 새 말을 따라 내려가고, 위를 읽는 중이면 그대로 둔다. */
  const atEnd = useRef(true);
  const count = useRef(items.length);
  const [hasNew, setHasNew] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ChatItem | null>(null);
  const remove = useMutation({
    mutationFn: (url: string) => apiSend('DELETE', url),
    onSuccess: () => setRemoving(null),
  });
  const last = items.at(-1);
  const toEnd = () => box.current?.scrollTo({ top: box.current.scrollHeight });

  useLayoutEffect(() => {
    const grew = items.length > count.current;
    count.current = items.length;
    if (atEnd.current || last?.remove) toEnd();
    else if (grew) setHasNew(true);
  }, [items.length, last?.key, last?.remove]);
  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(() => atEnd.current && toEnd());
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const lastAt = last?.at.getTime();
  useEffect(() => {
    if (!end.current || lastAt === undefined || !onSeen) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) onSeen(new Date(lastAt));
    });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [lastAt, onSeen]);

  const photos = items.filter((i) => i.file && isPhoto(i.file.name));
  return (
    <div className="itoc-thread">
      <div
        ref={box}
        className="itoc-messages"
        role="log"
        aria-label={label}
        // 키보드만으로도 지난 대화를 올려 볼 수 있어야 한다(axe scrollable-region-focusable).
        // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        onScroll={(e) => {
          const { scrollHeight, scrollTop, clientHeight } = e.currentTarget;
          atEnd.current = scrollHeight - scrollTop - clientHeight < 48;
          if (atEnd.current) setHasNew(false);
        }}
      >
        {items.length === 0 && <p className="text-sm text-fg-2">{empty}</p>}
        <ol className="m-0 grid list-none gap-3 p-0">
          {items.map((item) => (
            <li key={item.key} className="itoc-message" data-side={item.side}>
              <p className="flex flex-wrap items-center gap-x-2 text-xs text-fg-2">
                {item.side === 'memo' && (
                  <span className="itoc-memo-tag">
                    <Lock className="hn-i sm" aria-hidden />
                    {t('memoTag')}
                  </span>
                )}
                <b translate={item.isName ? 'no' : undefined}>{item.name}</b>
                <Time value={item.at} />
                {item.remove && (
                  <button
                    type="button"
                    className="hn-btn ghost icon sm ml-auto"
                    aria-label={t('remove', { what: summary(item) })}
                    onClick={() => {
                      remove.reset();
                      setRemoving(item);
                    }}
                  >
                    <Trash2 className="hn-i sm" />
                  </button>
                )}
              </p>
              {item.text && <p className="text-sm">{item.text}</p>}
              {item.body && (
                <p className="whitespace-pre-wrap break-words" translate="no">
                  {item.body}
                </p>
              )}
              {item.file &&
                (isPhoto(item.file.name) ? (
                  <button
                    type="button"
                    className="itoc-photo"
                    aria-label={t('zoom', { name: item.file.name })}
                    onClick={() => setViewing(item.key)}
                  >
                    {/* shortcut: 원본을 그대로 줄여 보여 준다. 사진이 많아 느려지면 서버에서 작은 그림을 만든다. */}
                    <img src={item.file.url} alt={item.file.name} loading="lazy" />
                  </button>
                ) : (
                  <a href={item.file.url} className="inline-flex items-center gap-1.5 break-all">
                    <FileText className="hn-i sm" aria-hidden />
                    <span translate="no">{item.file.name}</span>
                    <span className="whitespace-nowrap text-xs text-fg-2">
                      {formatBytes(item.file.sizeBytes)}
                    </span>
                  </a>
                ))}
            </li>
          ))}
        </ol>
        <div ref={end} className="h-px" />
      </div>
      {hasNew && (
        <button type="button" className="hn-btn sm itoc-new-message" onClick={toEnd}>
          <ArrowDown className="hn-i sm" aria-hidden />
          {t('newMessage')}
        </button>
      )}
      <PhotoViewer photos={photos} current={viewing} onChange={setViewing} />
      <Dialog open={removing !== null} title={t('removeTitle')} onClose={() => setRemoving(null)}>
        <div className="grid gap-4">
          <p className="break-words" translate="no">
            {removing && summary(removing)}
          </p>
          <p className="text-sm text-fg-2">{t('removeHint')}</p>
          <FormError error={remove.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="hn-btn" onClick={() => setRemoving(null)}>
              {t('cancel', { ns: 'common' })}
            </button>
            <button
              type="button"
              className="hn-btn danger"
              disabled={remove.isPending}
              onClick={() => removing?.remove && remove.mutate(removing.remove)}
            >
              {t('removeConfirm')}
            </button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}

const summary = (item: ChatItem) => {
  const text = item.file?.name ?? item.body ?? '';
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
};

function PhotoViewer({
  photos,
  current,
  onChange,
}: {
  photos: readonly ChatItem[];
  current: string | null;
  onChange: (key: string | null) => void;
}) {
  const { t } = useTranslation('chat');
  const [actual, setActual] = useState(false);
  const index = photos.findIndex((p) => p.key === current);
  const file = photos[index]?.file;
  const move = (step: number) => {
    const next = photos[index + step];
    if (!next) return;
    setActual(false);
    onChange(next.key);
  };
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    // 크게 펼쳤을 때 화살표는 사진 안을 움직인다.
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step && !actual) move(step);
  });
  const open = file !== undefined;
  useEffect(() => {
    if (!open) return;
    const listener = (e: KeyboardEvent) => onKey(e);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, [open]);
  const close = () => {
    setActual(false);
    onChange(null);
  };
  return (
    <Dialog open={open} title={file?.name ?? ''} isName wide onClose={close}>
      {file && (
        <div className="grid gap-3">
          <button
            type="button"
            className="itoc-zoom"
            data-actual={actual}
            aria-label={actual ? t('fit') : t('actual')}
            onClick={() => setActual(!actual)}
          >
            <img src={file.url} alt={file.name} />
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="hn-btn icon"
              aria-label={t('previous')}
              disabled={index === 0}
              onClick={() => move(-1)}
            >
              <ChevronLeft className="hn-i" />
            </button>
            <span className="text-sm tabular-nums" role="status">
              {index + 1} / {photos.length}
            </span>
            <button
              type="button"
              className="hn-btn icon"
              aria-label={t('next')}
              disabled={index === photos.length - 1}
              onClick={() => move(1)}
            >
              <ChevronRight className="hn-i" />
            </button>
            <button type="button" className="hn-btn" onClick={() => setActual(!actual)}>
              {actual ? t('fit') : t('actual')}
            </button>
            <a href={file.url} className="hn-btn ml-auto" download={file.name}>
              <Download className="hn-i sm" aria-hidden />
              {t('original')} ({formatBytes(file.sizeBytes)})
            </a>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** 글과 사진을 함께 보내는 칸. 쓰던 글은 draftKey로 남는다. */
export function Composer({
  url,
  draftKey,
  label,
  hint,
  submit,
  memo = false,
  files: withFiles = true,
  attached = 0,
}: {
  url: string;
  draftKey: string;
  label: string;
  hint: ReactNode;
  submit: string;
  /** 직원에게 보이지 않는 메모로 저장한다. */
  memo?: boolean;
  files?: boolean;
  /** 이미 올라간 파일 수 */
  attached?: number;
}) {
  const { t } = useTranslation('chat');
  const [body, setBody] = useDraft(draftKey);
  const [files, setFiles] = useState<File[]>([]);
  const send = useMutation({
    mutationFn: async () => {
      if (body.trim()) {
        await apiSend('POST', `${url}/comments`, memo ? { body, isInternal: true } : { body });
        setBody('');
      }
      const failed = await uploadFiles(`${url}/attachments`, files);
      // 올라가지 않은 파일만 남겨, 다시 누르면 그것만 보낸다.
      setFiles(files.filter((file) => failed.some((f) => f.file === file)));
      const session = failed.find((f) => isSessionError(f.error));
      if (session) throw session.error;
      return failed;
    },
  });
  return (
    <form
      className="itoc-composer"
      data-memo={memo}
      onSubmit={(e) => {
        e.preventDefault();
        // Ctrl+Enter는 잠긴 버튼을 거치지 않으므로 두 번 보내지 않게 여기서도 막는다.
        if (!send.isPending && (body.trim() || files.length > 0)) send.mutate();
      }}
    >
      <Field label={label} hint={hint}>
        {(control) => (
          <textarea
            {...control}
            className="hn-input"
            rows={3}
            maxLength={10_000}
            readOnly={send.isPending}
            value={body}
            onChange={(e) => setBody(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing)
                e.currentTarget.form?.requestSubmit();
            }}
            onPaste={(e) => {
              // 화면 캡처를 붙여 넣으면 사진으로 담는다. 표처럼 글자도 있으면 글자를 붙인다.
              const { files: pasted, types } = e.clipboardData;
              if (!withFiles || pasted.length === 0 || types.includes('text/plain')) return;
              e.preventDefault();
              setFiles([...files, ...pasted]);
            }}
          />
        )}
      </Field>
      <FormError error={send.error} />
      {send.data && <FailedFiles files={send.data} />}
      <div className="flex flex-wrap items-end gap-3">
        {withFiles && attached < MAX_ATTACHMENTS && (
          <FileField label={t('files')} files={files} onChange={setFiles} />
        )}
        <button
          type="submit"
          className={`hn-btn ml-auto ${memo ? '' : 'primary'}`}
          disabled={send.isPending || (!body.trim() && files.length === 0)}
        >
          {memo && <Lock className="hn-i sm" aria-hidden />}
          {send.isPending ? t('sending') : submit}
        </button>
      </div>
    </form>
  );
}
