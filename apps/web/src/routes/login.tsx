import { type LoginRequest, sessionResponse } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router';
import { z } from 'zod';
import { useTranslation } from 'react-i18next';
import { AuthCard } from '@/components/auth-card';
import { Field, FormError } from '@/components/form';
import { apiSend } from '@/lib/api';
import { announceLogin, sessionQuery, startSession } from '@/lib/session';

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
    if (await context.queryClient.ensureQueryData(sessionQuery))
      throw redirect({ to: '/dashboard' });
  },
  component: Login,
});

function Login() {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();
  const { redirect: target } = Route.useSearch();
  const login = useMutation({
    mutationFn: (body: LoginRequest) => apiSend('POST', '/api/auth/login', body, sessionResponse),
    onSuccess: (session) => {
      queryClient.clear();
      startSession(session);
      announceLogin(session.user.id);
      queryClient.setQueryData(sessionQuery.queryKey, session);
      router.history.push(target ?? '/dashboard');
    },
  });

  return (
    <AuthCard title={t('signIn')} description={t('signInHint')}>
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
        <Field label={t('loginId')} name="loginId" autoComplete="username" required />
        <Field
          label={t('password')}
          name="password"
          type="password"
          autoComplete="current-password"
          required
        />
        <FormError error={login.error} />
        <button type="submit" className="hn-btn primary" disabled={login.isPending}>
          {login.isPending ? t('signingIn') : t('signIn')}
        </button>
        <Link to="/" className="hn-btn ghost">
          {t('toPortal')}
        </Link>
      </form>
    </AuthCard>
  );
}
