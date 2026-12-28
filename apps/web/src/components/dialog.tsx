import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** 네이티브 <dialog>. 포커스 가두기와 Esc 닫기는 브라우저가 한다. */
export function Dialog({
  open,
  title,
  isName = false,
  wide = false,
  locked = false,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  /** 제목이 파일 이름처럼 번역하지 않을 데이터일 때 */
  isName?: boolean;
  wide?: boolean;
  /**
   * 한 번만 보여 주는 값이 든 창. 안에 둔 단추로만 닫힌다. ×도, Esc도, 바깥 누르기도 닫지 않는다.
   * 여는 쪽이 open을 바꿔야 닫힌다.
   */
  locked?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    if (open) ref.current?.showModal();
    else ref.current?.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className={`itoc-dialog ${wide ? 'wide' : ''}`}
      aria-labelledby={id}
      closedby={locked ? 'none' : undefined}
      onCancel={(e) => {
        // cancel은 안쪽 파일 고르기에서도 올라온다. 이 창의 것만 막는다.
        if (locked && e.target === e.currentTarget) e.preventDefault();
      }}
      onClose={(e) => {
        // closedby를 모르는 브라우저는 Esc를 두 번 누르면 닫는다. 내용은 그대로이니 다시 연다.
        if (locked && open) e.currentTarget.showModal();
        else onClose();
      }}
    >
      <div className="hn-panel-head">
        <h2 id={id} className="min-w-0 break-words" translate={isName ? 'no' : undefined}>
          {title}
        </h2>
        {!locked && (
          <button
            type="button"
            className="hn-btn ghost icon sm ml-auto"
            aria-label={t('close')}
            onClick={onClose}
          >
            <X className="hn-i" />
          </button>
        )}
      </div>
      {open && <div className="hn-panel-body">{children}</div>}
    </dialog>
  );
}
