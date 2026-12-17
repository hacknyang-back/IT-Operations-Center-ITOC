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
import {
  Bell,
  ExternalLink,
  FileChartColumn,
  FilePlus2,
  Inbox,
  KeyRound,
  Laptop,
  LayoutDashboard,
  LogOut,
  type LucideIcon,
  Menu,
  Network,
  ScrollText,
  ShieldCheck,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '@/components/auth-card';
import { BuildInfo, SampleDataBadge } from '@/components/chrome';
import { PreferenceControls } from '@/components/preference-controls';
import { ApiError, apiSend, errorText } from '@/lib/api';
import { sessionQuery } from '@/lib/session';
import { notificationsQuery } from '@/lib/tickets';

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
  link: LinkProps;
  label:
    | 'nav.dashboard'
    | 'nav.reports'
    | 'nav.tickets'
    | 'nav.register'
    | 'nav.assets'
    | 'nav.network'
    | 'nav.employees'
    | 'nav.users'
    | 'nav.audit'
    | 'nav.security';
  icon: LucideIcon;
  permission: Permission;
}[] = [
  {
    link: { to: '/dashboard' },
    label: 'nav.dashboard',
    icon: LayoutDashboard,
    permission: 'dashboard.read',
  },
  {
    link: { to: '/tickets', search: { status: 'OPEN' } },
    label: 'nav.tickets',
    icon: Inbox,
    permission: 'ticket.readAll',
  },
  {
    link: { to: '/tickets/new' },
    label: 'nav.register',
    icon: FilePlus2,
    permission: 'ticket.work',
  },
  {
    link: { to: '/reports' },
    label: 'nav.reports',
    icon: FileChartColumn,
    permission: 'report.create',
  },
  { link: { to: '/assets' }, label: 'nav.assets', icon: Laptop, permission: 'asset.read' },
  { link: { to: '/network' }, label: 'nav.network', icon: Network, permission: 'network.read' },
  { link: { to: '/employees' }, label: 'nav.employees', icon: Users, permission: 'employee.read' },
  { link: { to: '/users' }, label: 'nav.users', icon: UserCog, permission: 'user.manage' },
  { link: { to: '/audit' }, label: 'nav.audit', icon: ScrollText, permission: 'audit.read' },
  { link: { to: '/security' }, label: 'nav.security', icon: ShieldCheck, permission: 'audit.read' },
];

function AppLayout() {
  const { t } = useTranslation();
  const router = useRouter();
  const menu = useRef<HTMLDialogElement>(null);

  useEffect(() => router.subscribe('onResolved', () => menu.current?.close()), [router]);

  return (
    <div className="hn hn-shell" data-density="compact">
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
          <SampleDataBadge />
          <span className="spacer" />
          <NotificationBell />
          <PreferenceControls />
        </header>
        <main className="hn-main">
          <div className="hn-page">
            <Outlet />
          </div>
        </main>
        <footer className="hn-statusbar">
          <BuildInfo />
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
      <Link to="/dashboard" className="hn-brand">
        <img src="/brand/atlas-mark.svg" alt="" />
        <Wordmark />
      </Link>
      <nav className="hn-nav" aria-label={t('nav.label')}>
        {NAV.filter((item) => can(user.role, item.permission)).map(
          ({ link, label, icon: Icon }) => (
            <Link
              key={label}
              {...link}
              activeOptions={{ exact: link.to === '/tickets', includeSearch: false }}
            >
              <Icon className="hn-i" />
              {t(label)}
            </Link>
          ),
        )}
        <a href="/" target="_blank" rel="noreferrer">
          <ExternalLink className="hn-i" />
          {t('nav.portal')}
        </a>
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

function NotificationBell() {
  const { t } = useTranslation('tickets');
  const { data } = useQuery(notificationsQuery);
  const unread = data?.unread ?? 0;
  const label =
    unread > 0 ? t('notifications.unread', { count: unread }) : t('notifications.title');
  return (
    <Link to="/notifications" className="hn-btn ghost" title={label} aria-label={label}>
      <Bell className="hn-i" />
      {unread > 0 && <span className="hn-badge err">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
