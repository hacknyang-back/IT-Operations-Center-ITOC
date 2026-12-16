import { createRootRoute, Link, Outlet } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';

export const Route = createRootRoute({
  component: Outlet,
  notFoundComponent: NotFound,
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
