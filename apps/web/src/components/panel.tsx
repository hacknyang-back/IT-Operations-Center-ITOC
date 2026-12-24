import type { LucideIcon } from 'lucide-react';
import { type ReactNode, useId } from 'react';

export function Panel({
  title,
  icon: Icon,
  meta,
  children,
  flush = false,
  isName = false,
}: {
  title: string;
  icon?: LucideIcon;
  meta?: ReactNode;
  children: ReactNode;
  /** 표·목록처럼 안쪽 여백이 필요 없을 때 */
  flush?: boolean;
  /** 제목이 사람·장소 이름이면 번역하지 않는다 */
  isName?: boolean;
}) {
  const id = useId();
  return (
    <section className="hn-panel" aria-labelledby={id}>
      <div className="hn-panel-head">
        <h2 id={id}>
          {Icon && <Icon className="hn-i" aria-hidden />}
          {isName ? <span translate="no">{title}</span> : title}
        </h2>
        {meta && <div className="meta">{meta}</div>}
      </div>
      {flush ? children : <div className="hn-panel-body">{children}</div>}
    </section>
  );
}

/** 이름-값 목록. 값이 없는 항목은 그리지 않는다. */
export function Facts({ items }: { items: readonly (readonly [string, ReactNode])[] }) {
  return (
    <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
      {items
        .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value)))
        .map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-fg-2">{label}</dt>
            <dd className="m-0 break-words">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

/** 번역 문구의 <n> 자리에 들어가는 이름. 브라우저 자동 번역이 사람 이름을 바꾸지 않게 한다. */
export const NAME = { n: <span translate="no" /> };
