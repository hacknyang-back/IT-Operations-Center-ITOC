import { can, type CurrentUser } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, redirect, useRouter } from '@tanstack/react-router';
import {
  Armchair,
  Bell,
  ChartColumn,
  Ellipsis,
  HandHelping,
  KeyRound,
  LogOut,
  Ticket,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { BuildInfo, SampleDataBadge } from '@/components/chrome';
import { PhoneBarSlot, usePhone } from '@/components/phone';
import { PreferenceControls } from '@/components/preference-controls';
import { ApiError, apiSend, errorText } from '@/lib/api';
import { dropDrafts } from '@/lib/drafts';
import { useLive } from '@/lib/live';
import { activeNav, shellAdapter } from '@/lib/nav';
import { endSession, sessionQuery } from '@/lib/session';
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
  const { user, queryClient } = Route.useRouteContext();
  const router = useRouter();
  const phone = usePhone();
  // 권한이 바뀌거나 로그아웃하면 서버가 끊는다. 다시 이어지면 같은 사람, 같은 권한인지부터 본다.
  useLive('/api/events', String(user.id), () => {
    queryClient
      .fetchQuery({ ...sessionQuery, staleTime: 0 })
      .then((session) => {
        if (session && session.user.id !== user.id) window.location.reload();
        else if (!sameAccess(session?.user, user)) void router.invalidate();
      })
      .catch(() => undefined); // 서버에 닿지 않으면 다음에 이을 때 확인한다.
  });
  const mount = useRef<HTMLDivElement>(null);
  const focused = useRef<Element>(null);
  // 언어가 바뀌어 틀을 다시 만들어도 입력 중인 본문은 그대로 남는다.
  const [slots] = useState(() => ({
    main: document.createElement('main'),
    actions: slot(),
    foot: slot(),
    status: slot(),
    /** 휴대폰에서 본문 아래에 놓이는 버튼과 메뉴 */
    bar: slot(),
    phoneNav: slot(),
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
    // 본문과 겹치지 않도록 화면을 덮지 않고 틀의 줄로 넣는다.
    shell.el.querySelector('.hn-main')?.after(slots.bar);
    shell.el.querySelector('.hn-frame')?.append(slots.phoneNav);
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
          <PhoneBarSlot value={slots.bar}>
            <Outlet />
          </PhoneBarSlot>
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
      {phone && createPortal(<PhoneNav />, slots.phoneNav)}
    </>
  );
}

const sameAccess = (now: CurrentUser | undefined, before: CurrentUser) =>
  now?.id === before.id && now.role === before.role && !now.mustChangePassword;

/** 휴대폰의 아래쪽 메뉴. 나머지 메뉴는 '더보기'로 공통 틀의 메뉴를 연다. */
function PhoneNav() {
  const { t } = useTranslation();
  const items = [
    { to: '/tickets', search: { status: 'OPEN' }, icon: Ticket, label: t('phone.tickets') },
    { to: '/feedback', search: { view: 'todo' }, icon: HandHelping, label: t('phone.feedback') },
    { to: '/seats', search: {}, icon: Armchair, label: t('phone.seats') },
    { to: '/reports', search: {}, icon: ChartColumn, label: t('phone.reports') },
  ] as const;
  return (
    <nav className="itoc-phonenav" aria-label={t('phone.label')}>
      {items.map(({ icon: Icon, label, ...link }) => (
        <Link key={link.to} {...link} activeOptions={{ includeSearch: false }}>
          <Icon className="hn-i" aria-hidden />
          {label}
        </Link>
      ))}
      <button
        type="button"
        onClick={() => document.querySelector<HTMLElement>('.hn-menu-btn')?.click()}
      >
        <Ellipsis className="hn-i" aria-hidden />
        {t('phone.more')}
      </button>
    </nav>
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
      endSession(queryClient);
      dropDrafts();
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
      className={unread > 0 ? 'hn-btn itoc-bell' : 'hn-btn ghost icon'}
      title={label}
      aria-label={label}
    >
      <Bell className="hn-i" />
      {unread > 0 && <span className="tabular-nums">{unread > 99 ? '99+' : unread}</span>}
    </Link>
  );
}
