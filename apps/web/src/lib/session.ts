import { healthResponse, type SessionResponse, sessionResponse } from '@itoc/shared';
import { queryOptions } from '@tanstack/react-query';
import { ApiError, apiGet, setCsrfToken } from './api';
import { applyPreferences } from './preferences';

/** 로그인했거나 세션을 다시 확인했을 때. 계정에 저장된 언어·테마가 브라우저 값보다 우선한다. */
export function startSession(session: SessionResponse) {
  setCsrfToken(session.csrfToken);
  applyPreferences(session.user);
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
