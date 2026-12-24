import type { TicketDetail } from '@itoc/shared';
import { useQueryClient } from '@tanstack/react-query';
import { Lock, MessagesSquare, Move, PictureInPicture2, Send, X } from 'lucide-react';
import {
  type RefObject,
  useCallback,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { ticketQuery } from '@/lib/tickets';
import { type ChatItem, Composer, Thread } from './chat';

/** 요청자·IT팀의 말과 사진, 내부 메모. 작업 증빙은 작업 기록에 딸린 것이라 넣지 않는다. */
function chatItems({ comments, attachments }: TicketDetail): ChatItem[] {
  return [
    ...comments.map((c) => ({
      key: `c${c.id}`,
      at: c.createdAt,
      side: c.isInternal
        ? ('memo' as const)
        : c.byRequester
          ? ('left' as const)
          : ('right' as const),
      name: c.authorName,
      isName: true,
      body: c.body,
      remove: c.mine ? `/api/comments/${c.id}` : undefined,
    })),
    ...attachments
      .filter((a) => a.workLogId === null)
      .map((a) => ({
        key: `f${a.id}`,
        at: a.createdAt,
        side: a.byRequester ? ('left' as const) : ('right' as const),
        name: a.uploaderName,
        isName: true,
        file: {
          name: a.originalName,
          sizeBytes: a.sizeBytes,
          url: `/api/attachments/${a.id}`,
        },
        remove: a.mine ? `/api/attachments/${a.id}` : undefined,
      })),
  ].toSorted((a, b) => a.at.getTime() - b.at.getTime());
}

/**
 * 요청 안의 대화. floating이면 같은 칸이 그대로 떠올라 옮기고 크기를 바꿀 수 있는 창이 된다(휴대폰은 화면 전체).
 * 같은 칸이라 쓰던 글, 고른 파일, 읽던 자리가 그대로 남는다.
 */
export function Conversation({
  ticket,
  userId,
  closed,
  floating,
  onFloat,
}: {
  ticket: TicketDetail;
  userId: number;
  closed: boolean;
  floating: boolean;
  onFloat: (on: boolean) => void;
}) {
  const { t } = useTranslation('chat');
  const title = useId();
  const queryClient = useQueryClient();
  const root = useRef<HTMLElement>(null);
  const move = useFloatingWindow(root, floating, () => onFloat(false));
  const internal = ticket.kind === 'INTERNAL';
  const [memo, setMemo] = useState(internal);
  const { id } = ticket;
  const markRead = useCallback(
    (at: Date) => {
      // 읽음 표시는 실패해도 화면을 막지 않는다. 다음에 볼 때 다시 보낸다.
      apiSend('POST', `/api/tickets/${id}/read`, { upTo: at })
        .then(() => queryClient.invalidateQueries(ticketQuery(id)))
        .catch(() => undefined);
    },
    [id, queryClient],
  );
  const draft = `${userId}.${id}`;
  const url = `/api/tickets/${id}`;

  return (
    <section
      ref={root}
      className="hn-panel itoc-conversation"
      popover={floating ? 'manual' : undefined}
      role={floating ? 'dialog' : undefined}
      aria-labelledby={title}
      tabIndex={floating ? -1 : undefined}
    >
      <div className="hn-panel-head" onPointerDown={floating ? move.onPointerDown : undefined}>
        <h2 id={title}>
          <MessagesSquare className="hn-i" aria-hidden />
          {t('title')}
          {floating && (
            <span className="truncate text-sm font-normal text-fg-2" translate="no">
              {ticket.requesterName ?? ticket.ticketNo}
            </span>
          )}
        </h2>
        <div className="meta">
          {floating ? (
            <>
              <button
                type="button"
                className="hn-btn ghost icon sm max-[700px]:hidden"
                title={t('moveHint')}
                aria-label={t('moveHint')}
                onKeyDown={move.onKeyDown}
              >
                <Move className="hn-i sm" />
              </button>
              <button
                type="button"
                className="hn-btn ghost icon sm"
                aria-label={t('close')}
                onClick={() => onFloat(false)}
              >
                <X className="hn-i" />
              </button>
            </>
          ) : (
            <button type="button" className="hn-btn ghost sm" onClick={() => onFloat(true)}>
              <PictureInPicture2 className="hn-i sm" aria-hidden />
              {t('float')}
            </button>
          )}
        </div>
      </div>
      <Thread items={chatItems(ticket)} label={t('log')} empty={t('empty')} onSeen={markRead} />
      {!closed && (
        <div className="itoc-write" data-memo={memo}>
          {!internal && (
            <div className="hn-seg justify-self-start" role="group" aria-label={t('mode')}>
              <button type="button" aria-pressed={!memo} onClick={() => setMemo(false)}>
                <Send className="hn-i sm" aria-hidden /> {t('reply')}
              </button>
              <button type="button" aria-pressed={memo} onClick={() => setMemo(true)}>
                <Lock className="hn-i sm" aria-hidden /> {t('memo')}
              </button>
            </div>
          )}
          {/* 두 칸을 모두 두고 하나만 보인다. 오가도 고른 사진과 쓰던 글이 섞이거나 사라지지 않는다. */}
          {!internal && (
            <div hidden={memo}>
              <Composer
                url={url}
                draftKey={`${draft}.reply`}
                label={t('replyLabel')}
                hint={t('replyHint')}
                submit={t('replySend')}
                attached={ticket.attachments.length}
              />
            </div>
          )}
          <div hidden={!memo}>
            <Composer
              url={url}
              draftKey={`${draft}.memo`}
              label={t('memoLabel')}
              hint={internal ? t('keyHint') : t('memoHint')}
              submit={t('memoSave')}
              memo
              files={internal}
              attached={ticket.attachments.length}
            />
          </div>
        </div>
      )}
    </section>
  );
}

// ── 떠 있는 창: 제목 줄을 끌거나 화살표로 옮긴다. 크기는 모서리를 끌거나 Shift+화살표로 바꾼다. ──

const KEY = 'itoc.chat-window';
const STEP = 24;
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const between = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(Math.max(min, max), value));

function place(el: HTMLElement, box: Box) {
  const w = between(box.w, 320, window.innerWidth - 16);
  const h = between(box.h, 360, window.innerHeight - 16);
  Object.assign(el.style, {
    width: `${w}px`,
    height: `${h}px`,
    left: `${between(box.x, 8, window.innerWidth - w - 8)}px`,
    top: `${between(box.y, 8, window.innerHeight - h - 8)}px`,
  });
}
const boxOf = (el: HTMLElement): Box => {
  const { x, y, width: w, height: h } = el.getBoundingClientRect();
  return { x, y, w, h };
};
const isBox = (value: unknown): value is Box =>
  typeof value === 'object' &&
  value !== null &&
  ['x', 'y', 'w', 'h'].every((k) => Number.isFinite((value as Record<string, unknown>)[k]));

function savedBox(): Box {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (isBox(saved)) return saved;
  } catch {
    // 망가진 값이면 처음 자리에 연다.
  }
  return { x: window.innerWidth - 460, y: window.innerHeight - 660, w: 436, h: 620 };
}

function useFloatingWindow(
  root: RefObject<HTMLElement | null>,
  floating: boolean,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el || !floating) return;
    const opener = document.activeElement;
    el.showPopover();
    place(el, savedBox());
    el.focus({ preventScroll: true });
    const fit = () => place(el, boxOf(el));
    // 모서리를 끌어 바꾼 크기도 기억한다. 휴대폰의 화면 전체 크기는 기억하지 않는다.
    const save = () => {
      if (window.innerWidth > 700) localStorage.setItem(KEY, JSON.stringify(boxOf(el)));
    };
    const onKey = (e: KeyboardEvent) => {
      // 안에서 연 확인 창의 Esc는 그 창만 닫는다.
      if (e.key === 'Escape' && !(e.target instanceof Element && e.target.closest('dialog')))
        close();
    };
    el.addEventListener('keydown', onKey);
    window.addEventListener('resize', fit);
    el.addEventListener('pointerup', save);
    el.addEventListener('keyup', save);
    return () => {
      el.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', fit);
      el.removeEventListener('pointerup', save);
      el.removeEventListener('keyup', save);
      el.removeAttribute('style');
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, [root, floating]);

  return {
    onPointerDown(e: React.PointerEvent<HTMLElement>) {
      const el = root.current;
      if (!el || e.button !== 0 || (e.target instanceof Element && e.target.closest('button')))
        return;
      const bar = e.currentTarget;
      const start = boxOf(el);
      const { clientX, clientY, pointerId } = e;
      bar.setPointerCapture(pointerId);
      const onMove = (m: PointerEvent) =>
        place(el, { ...start, x: start.x + m.clientX - clientX, y: start.y + m.clientY - clientY });
      const stop = () => {
        bar.removeEventListener('pointermove', onMove);
        bar.removeEventListener('pointerup', stop);
        bar.removeEventListener('pointercancel', stop);
      };
      bar.addEventListener('pointermove', onMove);
      bar.addEventListener('pointerup', stop);
      bar.addEventListener('pointercancel', stop);
    },
    onKeyDown(e: React.KeyboardEvent) {
      const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
        e.key
      ];
      const el = root.current;
      if (!step || !el) return;
      e.preventDefault();
      const box = boxOf(el);
      const [dx = 0, dy = 0] = step.map((n) => n * STEP);
      place(
        el,
        e.shiftKey
          ? { ...box, w: box.w + dx, h: box.h + dy }
          : { ...box, x: box.x + dx, y: box.y + dy },
      );
    },
  };
}
