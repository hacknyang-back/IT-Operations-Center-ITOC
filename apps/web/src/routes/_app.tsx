import { can } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, redirect, useRouter } from '@tanstack/react-router';
import { Bell, KeyRound, LogOut } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { BuildInfo, SampleDataBadge } from '@/components/chrome';
import { PreferenceControls } from '@/components/preference-controls';
import { ApiError, apiSend, errorText } from '@/lib/api';
import { activeNav, shellAdapter } from '@/lib/nav';
import { sessionQuery } from '@/lib/session';
import { notificationsQuery } from '@/lib/tickets';
import { createShell } from '../../../../packages/hacknyang-shared-foundation/dist/hn-foundation.esm.js';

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

function slot() {
  const el = document.createElement('div');
  el.className = 'contents';
  return el;
}

/** 공통 틀(createShell)은 React 밖에서 그린다. 본문·상단·하단에는 React가 만든 내용을 포털로 넣는다. */
function AppLayout() {
  const { t } = useTranslation();
  const { user } = Route.useRouteContext();
  const router = useRouter();
  const mount = useRef<HTMLDivElement>(null);
  const focused = useRef<Element>(null);
  // 언어가 바뀌어 틀을 다시 만들어도 입력 중인 본문은 그대로 남는다.
  const [slots] = useState(() => ({
    main: document.createElement('main'),
    actions: slot(),
    foot: slot(),
    status: slot(),
  }));

  useLayoutEffect(() => {
    if (!mount.current) return;
    const shell = createShell(mount.current, {
      ...shellAdapter(
        (id) => t(`nav.${id}`),
        (permission) => can(user.role, permission),
      ),
      main: slots.main,
      actions: [slots.actions],
      status: [slots.status],
    });
    // 어댑터의 user에는 이름과 로그아웃만 있어, 역할과 비밀번호 변경까지 ITOC가 직접 그린다.
    const foot = shell.el.querySelector<HTMLElement>('.hn-side-foot');
    if (foot) {
      foot.append(slots.foot);
      foot.hidden = false;
    }
    const onClick = (e: MouseEvent) => {
      const link =
        e.target instanceof Element &&
        e.target.closest<HTMLAnchorElement>(
          ':is(.hn-nav, .hn-pills, .hn-brand) a[href], a.hn-brand',
        );
      if (!link || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      const href = link.getAttribute('href') ?? '/';
      // 직원 접수 화면만 새 탭으로 연다.
      if (href === '/') window.open(href, '_blank', 'noreferrer');
      else router.history.push(href);
    };
    shell.el.addEventListener('click', onClick);
    const paint = () => shell.setActive(activeNav(router.state.location.pathname));
    paint();
    const unsubscribe = router.subscribe('onResolved', paint);
    // 언어 버튼처럼 틀을 다시 만들게 한 요소에 포커스를 돌려준다.
    if (focused.current instanceof HTMLElement) focused.current.focus();
    return () => {
      focused.current = document.activeElement;
      unsubscribe();
      shell.destroy();
    };
  }, [router, slots, t, user.role]);

  return (
    <>
      <div ref={mount} data-density="compact" />
      {createPortal(
        <div className="hn-page">
          <Outlet />
        </div>,
        slots.main,
      )}
      {createPortal(
        <>
          <span className="max-[860px]:hidden">
            <SampleDataBadge />
          </span>
          <NotificationBell />
          <PreferenceControls look={false} />
        </>,
        slots.actions,
      )}
      {createPortal(<Account />, slots.foot)}
      {createPortal(
        <>
          <BuildInfo />
          <span className="min-[861px]:hidden">
            <SampleDataBadge />
          </span>
        </>,
        slots.status,
      )}
    </>
  );
}

function Account() {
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
      <span
        className="hn-avatar"
        aria-hidden
        title={`${user.name} · ${t(`role.${user.role}`)}`}
        translate="no"
      >
        {user.name[0]}
      </span>
      <div className="who">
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
      {logout.error && (
        <p role="alert" className="itoc-toast text-sm text-err">
          {errorText(logout.error)}
        </p>
      )}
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
    <Link
      to="/notifications"
      className="hn-btn ghost icon relative"
      title={label}
      aria-label={label}
    >
      <Bell className="hn-i" />
      {unread > 0 && <span className="itoc-unread">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
