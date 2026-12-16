import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { PreferenceControls } from './preference-controls';

export function Wordmark() {
  return (
    <span className="hn-wordmark" translate="no">
      <span>HackNyang</span>
      <b>ITOC</b>
    </span>
  );
}

export function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="hn grid min-h-dvh grid-rows-[auto_1fr] bg-page" data-density="comfortable">
      <header className="flex flex-wrap items-center justify-end gap-2 p-3">
        <PreferenceControls />
      </header>
      <main className="grid place-content-center px-4 pb-16">
        <div className="mb-5 flex items-center justify-center gap-3">
          <img src="/brand/atlas-mark.svg" alt="" width="64" height="64" />
          <div>
            <Wordmark />
            <p className="text-sm text-fg-2">{t('appName')}</p>
          </div>
        </div>
        <div className="hn-panel w-[min(25rem,calc(100vw-2rem))] p-7">
          <h1 className="text-xl font-bold">{title}</h1>
          <p className="mt-1.5 text-sm text-fg-2">{description}</p>
          {children}
        </div>
      </main>
    </div>
  );
}
