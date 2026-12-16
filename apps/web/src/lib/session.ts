import { type SessionResponse, sessionResponse } from '@itoc/shared';
import { queryOptions } from '@tanstack/react-query';
import { ApiError, apiGet, setCsrfToken } from './api';

/** 로그인하지 않았으면 null */
export const sessionQuery = queryOptions({
  queryKey: ['session'],
  queryFn: async (): Promise<SessionResponse | null> => {
    try {
      const session = await apiGet('/api/auth/me', sessionResponse);
      setCsrfToken(session.csrfToken);
      return session;
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return null;
      throw err;
    }
  },
  staleTime: 60_000,
});
