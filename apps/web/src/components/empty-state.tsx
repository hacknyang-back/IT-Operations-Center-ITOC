import type { ReactNode } from 'react';

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="hn-empty">
      <img src="/brand/atlas-empty.svg" alt="" width="200" height="143" className="mx-auto" />
      <p className="text-fg-2">{children}</p>
    </div>
  );
}
