import { USER_ROLE_LABELS } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, redirect, useRouter } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { ApiError, apiPost } from '@/lib/api';
import { sessionQuery } from '@/lib/session';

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

function AppLayout() {
  const { user, queryClient } = Route.useRouteContext();
  const router = useRouter();
  const logout = useMutation({
    mutationFn: async () => {
      try {
        await apiPost('/api/auth/logout');
      } catch (err) {
        // 이미 만료된 세션이면 로그아웃된 것과 같다.
        if (!(err instanceof ApiError && err.status === 401)) throw err;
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
    <div className="min-h-svh">
      <header className="flex h-14 items-center justify-between border-b px-6">
        <Link to="/" className="font-bold tracking-tight">
          IT Operations Center
        </Link>
        <div className="flex items-center gap-3 text-sm">
          {logout.error && (
            <span role="alert" className="text-destructive">
              {logout.error.message}
            </span>
          )}
          <span>
            <span className="font-medium">{user.name}</span>
            <span className="ml-1.5 text-muted-foreground">{USER_ROLE_LABELS[user.role]}</span>
          </span>
          <Button asChild variant="ghost" size="sm">
            <Link to="/change-password">비밀번호 변경</Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => logout.mutate()}
            disabled={logout.isPending}
          >
            로그아웃
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl p-6">
        <Outlet />
      </main>
    </div>
  );
}
