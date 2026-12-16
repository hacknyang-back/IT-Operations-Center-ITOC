import { healthResponse } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Button } from '@/components/ui/button';
import { apiGet } from '@/lib/api';

export const Route = createFileRoute('/')({ component: Home });

const dateTime = new Intl.DateTimeFormat('ko-KR', {
  dateStyle: 'long',
  timeStyle: 'medium',
  timeZone: 'Asia/Seoul',
});

function Home() {
  const health = useQuery({
    queryKey: ['health'],
    queryFn: () => apiGet('/api/health', healthResponse),
    refetchInterval: 30_000,
  });

  return (
    <main className="grid min-h-svh place-content-center justify-items-center gap-6 px-6">
      <div className="text-center">
        <h1 className="text-3xl font-bold tracking-tight">IT Operations Center</h1>
        <p className="mt-2 text-muted-foreground">사내 IT 요청·업무·자산·IP 통합 운영</p>
      </div>
      <div role="status" className="text-center text-sm">
        {health.isPending && '서버 상태를 확인하는 중입니다…'}
        {health.isError && <p className="text-destructive">{health.error.message}</p>}
        {health.isSuccess && (
          <>
            <p className="font-medium">서버와 데이터베이스가 정상입니다.</p>
            <p className="mt-1 text-muted-foreground tabular-nums">
              DB 시각 {dateTime.format(new Date(health.data.dbTime))}
            </p>
          </>
        )}
      </div>
      {health.isError && (
        <Button onClick={() => void health.refetch()} disabled={health.isFetching}>
          다시 시도
        </Button>
      )}
    </main>
  );
}
