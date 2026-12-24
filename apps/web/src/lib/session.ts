import {
  can,
  type CurrentUser,
  healthResponse,
  type Permission,
  type SessionResponse,
  sessionResponse,
} from '@itoc/shared';
import { type QueryClient, queryOptions } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';
import { ApiError, apiGet, setCsrfToken } from './api';
import { dropDrafts } from './drafts';
import { applyPreferences } from './preferences';

/** 로그인했거나 세션을 다시 확인했을 때. 계정에 저장된 언어·테마가 브라우저 값보다 우선한다. */
export function startSession(session: SessionResponse) {
  setCsrfToken(session.csrfToken);
  dropDrafts(String(session.user.id)); // 앞사람이 쓰던 글을 남기지 않는다.
  applyPreferences(session.user);
}

/**
 * 로그인이 끝났다. 다음 사람에게 앞사람이 보던 내용이 보이지 않도록 기억한 것을 모두 비운다.
 * 쓰던 글은 여기서 지우지 않는다. 시간이 지나 끊긴 사람이 다시 로그인해 이어 쓰고, 다른 사람이 로그인하면 지워진다.
 */
export function endSession(queryClient: QueryClient) {
  queryClient.clear();
  queryClient.setQueryData(sessionQuery.queryKey, null);
}

const tabs = new BroadcastChannel('itoc-session');
/** 이 탭에서 로그인한 사람을 다른 탭에 알린다. */
export const announceLogin = (userId: number) => tabs.postMessage(userId);
/** 다른 탭에서 다른 사람이 로그인하면 처음부터 연다. 같은 사람이면 적던 내용을 그대로 둔다. */
export function followOtherTabs(queryClient: QueryClient) {
  tabs.addEventListener('message', ({ data }: MessageEvent<number>) => {
    const session = queryClient.getQueryData(sessionQuery.queryKey);
    if (session && session.user.id !== data) window.location.reload();
  });
}

/** 로그인하지 않았으면 null */
export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async (): Promise<SessionResponse | null> => {
    try {
      const session = await apiGet('/api/auth/me', sessionResponse);
      startSession(session);
      return session;
    } catch (err) {
      if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') return null;
      throw err;
    }
  },
  staleTime: 60_000,
});

export const healthQuery = queryOptions({
  queryKey: ['health'],
  queryFn: () => apiGet('/api/health', healthResponse),
  staleTime: 5 * 60_000,
});

/** 권한이 없는 화면은 없는 주소처럼 보인다. 실제로 막는 것은 서버다. */
export function requirePermission(user: CurrentUser, permission: Permission) {
  if (!can(user.role, permission)) throw notFound();
}
