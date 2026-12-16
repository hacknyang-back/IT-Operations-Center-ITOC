import type { ReactNode } from 'react';

/** 404·오류처럼 화면 전체를 대신하는 안내 */
export function MessagePage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="hn grid min-h-dvh place-content-center justify-items-center gap-4 bg-page p-4 text-center">
      <img src="/brand/atlas-empty.svg" alt="" width="240" height="171" />
      <h1 className="text-xl font-bold">{title}</h1>
      {children}
    </main>
  );
}
