import { X } from 'lucide-react';
import { type ReactNode, useEffect, useId, useRef } from 'react';
import { useTranslation } from 'react-i18next';

/** 네이티브 <dialog>. 포커스 가두기와 Esc 닫기는 브라우저가 한다. */
export function Dialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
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
    <dialog ref={ref} className="itoc-dialog" aria-labelledby={id} onClose={onClose}>
      <div className="hn-panel-head">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="hn-btn ghost icon sm ml-auto"
          aria-label={t('close')}
          onClick={onClose}
        >
          <X className="hn-i" />
        </button>
      </div>
      {open && <div className="hn-panel-body">{children}</div>}
    </dialog>
  );
}
