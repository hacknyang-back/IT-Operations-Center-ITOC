import { can, type Permission } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  createFileRoute,
  Link,
  type LinkProps,
  Outlet,
  redirect,
  useRouter,
} from '@tanstack/react-router';
import { House, KeyRound, LogOut, type LucideIcon, Menu, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '@/components/auth-card';
import { PreferenceControls } from '@/components/preference-controls';
import { ApiError, apiSend, errorText } from '@/lib/api';
import { healthQuery, sessionQuery } from '@/lib/session';

/** 로그인이 필요한 모든 화면의 공통 틀. 실제 권한 검사는 서버가 한다. */
export const Route = createFileRoute('/_app')({
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery);
    if (!session) throw redirect({ to: '/login', search: { redirect: location.href } });
    if (session.user.mustChangePassword) throw redirect({ to: '/change-password' });
    return { user: session.user };
  },
  component: AppLayout,
});

const NAV: {
  to: LinkProps['to'];
  label: 'nav.home';
  icon: LucideIcon;
  permission?: Permission;
}[] = [{ to: '/', label: 'nav.home', icon: House }];

function AppLayout() {
  const { t } = useTranslation();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const menu = useRef<HTMLDialogElement>(null);
  const { data: health, isError } = useQuery(healthQuery);

  useEffect(() => router.subscribe('onResolved', () => menu.current?.close()), [router]);

  return (
    <div
      className="hn hn-shell"
      data-density={user.role === 'EMPLOYEE' ? 'comfortable' : 'compact'}
    >
      <aside className="hn-side">
        <Sidebar />
      </aside>
      <dialog ref={menu} className="itoc-dialog itoc-drawer" aria-label={t('nav.label')}>
        <div className="hn-side">
          <button
            type="button"
            className="hn-btn ghost icon self-end"
            aria-label={t('nav.close')}
            onClick={() => menu.current?.close()}
          >
            <X className="hn-i" />
          </button>
          <Sidebar />
        </div>
      </dialog>
      <div className="hn-frame">
        <header className="hn-topbar">
          <button
            type="button"
            className="hn-btn ghost icon itoc-menu-btn"
            aria-label={t('nav.open')}
            onClick={() => menu.current?.showModal()}
          >
            <Menu className="hn-i" />
          </button>
          {health?.dataMode === 'SAMPLE' && (
            <span className="hn-badge warn" title={t('sampleDataHint')}>
              {t('sampleData')}
            </span>
          )}
          <span className="spacer" />
          <PreferenceControls />
        </header>
        <main className="hn-main">
          <div className="hn-page">
            <Outlet />
          </div>
        </main>
        <footer className="hn-statusbar">
          <span translate="no">
            {health ? (
              <>
                v{health.version} · <code>{health.commit}</code>
              </>
            ) : (
              isError && t('buildUnknown')
            )}
          </span>
        </footer>
      </div>
    </div>
  );
}

function Sidebar() {
  const { t } = useTranslation();
  const { user, queryClient } = Route.useRouteContext();
  const router = useRouter();
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await apiSend('POST', '/api/auth/logout');
      } catch (err) {
        // 이미 만료된 세션이면 로그아웃된 것과 같다.
        if (!(err instanceof ApiError && err.code === 'UNAUTHENTICATED')) throw err;
      }
    },
    onSuccess: async () => {
      // 다음 사용자에게 이전 사용자의 데이터가 보이지 않도록 모두 비운다.
      queryClient.clear();
      queryClient.setQueryData(sessionQuery.queryKey, null);
      await router.navigate({ to: '/login' });
    },
  });

  return (
    <>
      <Link to="/" className="hn-brand">
        <img src="/brand/atlas-mark.svg" alt="" />
        <Wordmark />
      </Link>
      <nav className="hn-nav" aria-label={t('nav.label')}>
        {NAV.filter((item) => !item.permission || can(user.role, item.permission)).map(
          ({ to, label, icon: Icon }) => (
            <Link key={to} to={to} activeOptions={{ exact: to === '/' }}>
              <Icon className="hn-i" />
              {t(label)}
            </Link>
          ),
        )}
      </nav>
      {logout.error && (
        <p role="alert" className="text-xs text-err">
          {errorText(logout.error)}
        </p>
      )}
      <div className="hn-side-foot">
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-fg" translate="no">
            {user.name}
          </p>
          <p className="truncate text-xs">{t(`role.${user.role}`)}</p>
        </div>
        <Link
          to="/change-password"
          className="hn-btn ghost icon sm"
          title={t('changePassword', { ns: 'auth' })}
          aria-label={t('changePassword', { ns: 'auth' })}
        >
          <KeyRound className="hn-i sm" />
        </Link>
        <button
          type="button"
          className="hn-btn ghost icon sm"
          title={t('signOut', { ns: 'auth' })}
          aria-label={t('signOut', { ns: 'auth' })}
          onClick={() => logout.mutate()}
          disabled={logout.isPending}
        >
          <LogOut className="hn-i sm" />
        </button>
      </div>
    </>
  );
}
