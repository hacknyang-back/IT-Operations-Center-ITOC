import { createFileRoute, Link, Outlet } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '@/components/auth-card';
import { BuildInfo, SampleDataBadge } from '@/components/chrome';
import { PreferenceControls } from '@/components/preference-controls';

/** 로그인 없이 쓰는 직원 화면의 공통 틀 */
export const Route = createFileRoute('/_portal')({ component: PortalLayout });

function PortalLayout() {
  const { t } = useTranslation('portal');
  return (
    <div className="hn grid min-h-dvh grid-rows-[auto_1fr_auto] bg-page" data-density="comfortable">
      <header className="itoc-bar flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <Link to="/" className="flex items-center gap-2.5 no-underline">
          <img src="/brand/atlas-mark.svg" alt="" width="36" height="36" />
          <Wordmark />
        </Link>
        <SampleDataBadge />
        <nav className="flex flex-wrap items-center gap-1" aria-label={t('nav.label')}>
          <Link to="/" activeOptions={{ exact: true }} className="hn-btn ghost sm">
            {t('nav.new')}
          </Link>
          <Link to="/lookup" className="hn-btn ghost sm">
            {t('nav.lookup')}
          </Link>
        </nav>
        <span className="flex-1" />
        <Link to="/login" className="hn-btn ghost sm">
          {t('nav.staff')}
        </Link>
        <PreferenceControls />
      </header>
      <main className="mx-auto w-full max-w-[1120px] px-4 py-6">
        <Outlet />
      </main>
      <footer className="flex flex-wrap gap-x-4 border-t border-line px-4 py-2 text-xs text-fg-2">
        <BuildInfo />
        <Link to="/trust">{t('nav.trust')}</Link>
      </footer>
    </div>
  );
}
