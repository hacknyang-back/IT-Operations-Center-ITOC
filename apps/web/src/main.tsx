import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRouter, RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ApiError } from './lib/api';
import { sessionQuery } from './lib/session';
import { routeTree } from './routeTree.gen';
import './lib/preferences';
import './styles.css';

/** 사용 중에 세션이 끝나면, 라우트 가드가 로그인 화면으로 보내도록 한다. */
function handleExpiredSession(err: Error) {
  if (err instanceof ApiError && err.code === 'UNAUTHENTICATED') {
    queryClient.setQueryData(sessionQuery.queryKey, null);
    void router.invalidate();
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError: handleExpiredSession }),
  mutationCache: new MutationCache({ onError: handleExpiredSession }),
  defaultOptions: { queries: { retry: 1 } },
});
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
