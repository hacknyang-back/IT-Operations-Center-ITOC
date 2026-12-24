import { createContext, type ReactNode, use, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';

const query = window.matchMedia('(max-width: 860px)'); // 공통 틀이 메뉴를 접는 폭
const subscribe = (onChange: () => void) => {
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
};
export const usePhone = () => useSyncExternalStore(subscribe, () => query.matches);

/** 공통 틀이 휴대폰 화면 아래에 비워 둔 자리 */
export const PhoneBarSlot = createContext<HTMLElement | null>(null);

/** 넓은 화면에서는 제자리에, 휴대폰에서는 엄지가 닿는 화면 아래에 그린다. 버튼은 늘 한 벌이다. */
export function PhoneBar({ label, children }: { label: string; children: ReactNode }) {
  const slot = use(PhoneBarSlot);
  const phone = usePhone();
  if (!phone || !slot) return <div className="flex flex-wrap gap-2 empty:hidden">{children}</div>;
  return createPortal(
    <div className="itoc-phonebar" role="group" aria-label={label}>
      {children}
    </div>,
    slot,
  );
}
