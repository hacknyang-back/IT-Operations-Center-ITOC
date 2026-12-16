import type { ChangePasswordRequest } from '@itoc/shared';
import { useMutation, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useRouter } from '@tanstack/react-router';
import { AuthCard, Field, FormError } from '@/components/auth-card';
import { Button } from '@/components/ui/button';
import { apiPost } from '@/lib/api';
import { sessionQuery } from '@/lib/session';

export const Route = createFileRoute('/change-password')({
  beforeLoad: async ({ context }) => {
    if (!(await context.queryClient.ensureQueryData(sessionQuery)))
      throw redirect({ to: '/login' });
  },
  component: ChangePassword,
});

function ChangePassword() {
  const router = useRouter();
  const { queryClient } = Route.useRouteContext();
  const { data: session } = useSuspenseQuery(sessionQuery);
  const change = useMutation({
    mutationFn: async ({ confirm, ...body }: ChangePasswordRequest & { confirm: string }) => {
      if (confirm !== body.newPassword) throw new Error('새 비밀번호가 서로 다릅니다.');
      await apiPost('/api/auth/change-password', body);
    },
    onSuccess: async () => {
      await queryClient.fetchQuery({ ...sessionQuery, staleTime: 0 });
      await router.navigate({ to: '/' });
    },
  });

  return (
    <AuthCard
      title="비밀번호 변경"
      description={
        session?.user.mustChangePassword
          ? '처음 로그인하셨습니다. 계속하려면 비밀번호를 바꿔 주세요.'
          : '변경하면 다른 기기에서는 로그아웃됩니다.'
      }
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
          label="현재 비밀번호"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
        />
        <Field
          label="새 비밀번호 (10자 이상)"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={10}
        />
        <Field
          label="새 비밀번호 확인"
          name="confirm"
          type="password"
          autoComplete="new-password"
        />
        <FormError error={change.error} />
        <Button type="submit" size="lg" className="h-10" disabled={change.isPending}>
          {change.isPending ? '변경 중…' : '비밀번호 변경'}
        </Button>
      </form>
    </AuthCard>
  );
}
