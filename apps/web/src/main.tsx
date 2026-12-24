import './lib/zod-csp';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { isSessionError } from './lib/api';
import { endSession, followOtherTabs, sessionQuery } from './lib/session';
import { routeTree } from './routeTree.gen';
import './lib/preferences';
import './styles.css';

/** 사용 중에 세션이 끝나거나 바뀌면 다시 맞춘다. 끝났으면 라우트 가드가 로그인 화면으로 보낸다. */
function handleSessionError(err: Error) {
  if (!isSessionError(err)) return;
  if (err.code === 'UNAUTHENTICATED') {
    endSession(queryClient);
    void router.invalidate();
    return;
  }
  // 다른 탭에서 다시 로그인하면 이 탭의 토큰은 옛것이다. 새로 받아 두면 다시 눌렀을 때 저장된다.
  const before = queryClient.getQueryData(sessionQuery.queryKey)?.user.id;
  void queryClient
    .fetchQuery({ ...sessionQuery, staleTime: 0 })
    .then((session) => {
      // 다른 사람으로 로그인했으면 앞사람이 보던 내용과 입력을 그 사람 이름으로 저장하지 않게 처음부터 연다.
      if (session && session.user.id !== before) window.location.reload();
      // 같은 사람에게 권한이 없는 것은 다시 불러와도 같으므로 오류만 보여 준다.
      else if (err.code !== 'FORBIDDEN') void router.invalidate();
    })
    .catch(() => undefined);
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleSessionError }),
  mutationCache: new MutationCache({
    onError: handleSessionError,
    // 저장에 성공했든 충돌로 실패했든 화면을 최신 상태로 맞춘다.
    onSettled: () =>
      queryClient.invalidateQueries({
        // 접수 화면의 토큰은 바꾸지 않는다. 응답을 못 받아 다시 보낼 때 같은 토큰이어야 중복 접수가 막힌다.
        predicate: ({ queryKey }) => queryKey[0] !== 'session' && queryKey[0] !== 'intake-context',
      }),
  }),
  defaultOptions: { queries: { retry: 1 } },
});
followOtherTabs(queryClient);
const router = createRouter({ routeTree, context: { queryClient } });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}

const root = document.getElementById('root');
if (!root) throw new Error('#root 요소가 없습니다.');

createRoot(root).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
