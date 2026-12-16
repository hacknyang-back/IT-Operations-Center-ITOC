import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  type ErrorComponentProps,
  Link,
  Outlet,
  useRouter,
} from '@tanstack/react-router';
import { Button } from '@/components/ui/button';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: LoadError,
});

function NotFound() {
  return (
    <main className="grid min-h-svh place-content-center justify-items-center gap-4">
      <h1 className="text-xl font-semibold">페이지를 찾을 수 없습니다.</h1>
      <Button asChild variant="outline">
        <Link to="/">처음으로</Link>
      </Button>
    </main>
  );
}

function LoadError({ error }: ErrorComponentProps) {
  const router = useRouter();
  return (
    <main className="grid min-h-svh place-content-center justify-items-center gap-4">
      <h1 className="text-xl font-semibold">화면을 불러오지 못했습니다.</h1>
      <p role="alert" className="text-muted-foreground">
        {error instanceof Error ? error.message : '알 수 없는 오류입니다.'}
      </p>
      <Button onClick={() => void router.invalidate()}>다시 시도</Button>
    </main>
  );
}
