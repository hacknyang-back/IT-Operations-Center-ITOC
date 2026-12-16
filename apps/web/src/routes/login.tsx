import { type LoginRequest, sessionResponse } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { z } from 'zod';
import { AuthCard, Field, FormError } from '@/components/auth-card';
import { Button } from '@/components/ui/button';
import { apiPost, setCsrfToken } from '@/lib/api';
import { sessionQuery } from '@/lib/session';

const search = z.object({
  // 이 사이트 안의 경로만 받는다(//다른사이트 같은 외부 이동 차단).
  redirect: z
    .string()
    .regex(/^\/(?![/\\])/)
    .optional()
    .catch(undefined),
});

export const Route = createFileRoute('/login')({
  validateSearch: search,
  beforeLoad: async ({ context }) => {
    if (await context.queryClient.ensureQueryData(sessionQuery)) throw redirect({ to: '/' });
  },
  component: Login,
});

function Login() {
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();
  const { redirect: target } = Route.useSearch();
  const login = useMutation({
    mutationFn: (body: LoginRequest) => apiPost('/api/auth/login', body, sessionResponse),
    onSuccess: (session) => {
      setCsrfToken(session.csrfToken);
      queryClient.setQueryData(sessionQuery.queryKey, session);
      router.history.push(target ?? '/');
    },
  });

  return (
    <AuthCard title="IT Operations Center" description="사내 계정으로 로그인해 주세요.">
      <form
        className="mt-6 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          login.mutate({
            loginId: String(form.get('loginId')),
            password: String(form.get('password')),
          });
        }}
      >
        <Field label="아이디" name="loginId" autoComplete="username" />
        <Field label="비밀번호" name="password" type="password" autoComplete="current-password" />
        <FormError error={login.error} />
        <Button type="submit" size="lg" className="h-10" disabled={login.isPending}>
          {login.isPending ? '로그인 중…' : '로그인'}
        </Button>
      </form>
    </AuthCard>
  );
}
