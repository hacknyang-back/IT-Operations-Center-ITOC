import { USER_ROLE_LABELS } from '@itoc/shared';
import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/_app/')({ component: Home });

function Home() {
  const { user } = Route.useRouteContext();
  return (
    <>
      <h1 className="text-2xl font-bold tracking-tight">{user.name}님, 안녕하세요.</h1>
      <p className="mt-2 text-muted-foreground">
        {[user.departmentName, USER_ROLE_LABELS[user.role]].filter(Boolean).join(' · ')} 계정으로
        로그인했습니다. 아직 열린 업무 화면이 없습니다.
      </p>
    </>
  );
}
