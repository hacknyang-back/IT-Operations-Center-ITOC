import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

type Versioned = { id: number; version: number } | null | undefined;
export const isStale = (base: Versioned, latest: Versioned) =>
  base?.id !== latest?.id || base?.version !== latest?.version;

/**
 * 창을 열 때 본 내용을 붙잡아 둔다. 화면 뒤에서 새로 받은 version으로 저장하면
 * 그 사이 다른 사람이 바꾼 것을 모르고 덮어쓰므로, 저장에는 늘 base의 version을 쓴다.
 */
export function usePinned<T extends Versioned>(latest: T) {
  const [base, setBase] = useState(latest);
  return { base, stale: isStale(base, latest), refresh: () => setBase(latest) };
}

/** 창을 연 뒤에 다른 사람이 같은 것을 바꿨다는 안내. children에는 지금 상태를 보여 준다. */
export function StaleNotice({
  message,
  action,
  onRefresh,
  children,
}: {
  message?: string;
  /** 생략하면 양식을 최신 내용으로 다시 채운다(입력한 내용은 지워진다). */
  action?: string;
  onRefresh: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div role="status" className="hn-guard warn grid gap-2 text-sm">
      <p>{message ?? t('stale.changed')}</p>
      {children && <p className="flex flex-wrap items-center gap-2">{children}</p>}
      <button type="button" className="hn-btn sm justify-self-start" onClick={onRefresh}>
        {action ?? t('stale.reload')}
      </button>
      {!action && <p className="text-xs text-fg-2">{t('stale.reloadHint')}</p>}
    </div>
  );
}
