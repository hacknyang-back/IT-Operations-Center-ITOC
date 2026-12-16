import type { ChangePasswordRequest } from '@itoc/shared';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useRouter } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AuthCard } from '@/components/auth-card';
import { Field, FormError } from '@/components/form';
import { ApiError, apiSend } from '@/lib/api';
import { sessionQuery } from '@/lib/session';

export const Route = createFileRoute('/change-password')({
  beforeLoad: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(sessionQuery)))
      throw redirect({ to: '/login' });
  },
  component: ChangePassword,
});

function ChangePassword() {
  const { t } = useTranslation('auth');
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();
  const { data: session } = useSuspenseQuery(sessionQuery);
  const change = useMutation({
    mutationFn: async ({ confirm, ...body }: ChangePasswordRequest & { confirm: string }) => {
      if (confirm !== body.newPassword) throw new ApiError('PASSWORD_MISMATCH');
      await apiSend('POST', '/api/auth/change-password', body);
    },
    onSuccess: async () => {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
      await router.navigate({ to: '/tickets', search: { status: 'OPEN' } });
    },
  });

  return (
    <AuthCard
      title={t('changePassword')}
      description={session?.user.mustChangePassword ? t('firstLogin') : t('changeHint')}
    >
      <form
        className="mt-6 grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          change.mutate({
            currentPassword: String(form.get('currentPassword')),
            newPassword: String(form.get('newPassword')),
            confirm: String(form.get('confirm')),
          });
        }}
      >
        <Field
          required
          label={t('currentPassword')}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <Field
          required
          label={t('newPassword')}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={10}
        />
        <Field
          required
          label={t('confirmPassword')}
          name="confirm"
          type="password"
          autoComplete="new-password"
        />
        <FormError error={change.error} />
        <button type="submit" className="hn-btn primary" disabled={change.isPending}>
          {change.isPending ? t('changing') : t('changePassword')}
        </button>
        {session && !session.user.mustChangePassword && (
          <Link to="/tickets" className="hn-btn ghost">
            {t('goHome', { ns: 'common' })}
          </Link>
        )}
      </form>
    </AuthCard>
  );
}
