import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';

/**
 * 서버가 "무엇이 바뀌었다"고 알려 주면(SSE) 보고 있는 내용을 API로 다시 읽는다. 알림에는 내용이 없다.
 * 이어져 있지 않은 동안에는 예전처럼 정해진 간격으로 다시 묻는다.
 */

/** 다른 사람 때문에 바뀌는 화면. 나머지(분류·부서·보고서)는 화면을 옮기거나 저장할 때 다시 읽는다. */
const LIVE_KEYS = new Set<unknown>([
  'agents',
  'ai',
  'dashboard',
  'feedback',
  'my-ticket',
  'my-tickets',
  'notifications',
  'seats',
  'ticket',
  'ticket-counts',
  'tickets',
]);
const SAFETY = 5 * 60_000;
const GAP = 1_000;
/** 끊긴 뒤 이만큼 지나도 다시 이어지지 않으면 정해진 간격으로 묻기 시작한다. */
const GIVE_UP = 30_000;

let connected = false;
/** 이어져 있으면 5분마다 한 번만 확인하고, 아니면 ms마다 묻는다. */
export const pollEvery = (ms: number) => () => (connected ? SAFETY : ms);

interface Options {
  url: string;
  refresh: () => void;
  /** 끊겼다가 다시 이어졌다. 그 사이에 권한이나 로그인한 사람이 바뀌었을 수 있다. */
  onReturn?: () => void;
}

function connect({ url, refresh, onReturn }: Options) {
  let source: EventSource | undefined;
  let retry: number | undefined;
  let waiting: number | undefined;
  let fallback: number | undefined;
  let failures = 0;
  let returning = false;
  let refreshedAt = 0;

  const refreshNow = () => {
    clearTimeout(waiting);
    waiting = undefined;
    refreshedAt = Date.now();
    refresh();
  };
  /** 처음 것은 바로, 잇달아 온 것은 1초에 한 번으로 모은다. 마지막 변경은 빠지지 않는다. */
  const refreshSoon = () => {
    waiting ??= window.setTimeout(refreshNow, Math.max(0, refreshedAt + GAP - Date.now()));
  };
  const close = () => {
    clearTimeout(retry);
    clearTimeout(waiting);
    waiting = undefined;
    source?.close();
    source = undefined;
    connected = false;
  };
  const open = () => {
    if (source || document.hidden) return;
    const current = new EventSource(url);
    source = current;
    current.addEventListener('ready', () => {
      if (source !== current) return;
      clearTimeout(fallback);
      failures = 0;
      connected = true;
      if (returning) onReturn?.();
      returning = true;
      refreshNow(); // 끊겨 있던 사이에 바뀐 것을 받는다.
    });
    current.addEventListener('change', () => {
      if (source === current) refreshSoon();
    });
    current.addEventListener('error', () => {
      if (source !== current) return;
      const lost = connected;
      close();
      failures += 1;
      // 바로 다시 묻지 않는다. 다른 탭에서 로그아웃하고 다시 로그인하는 사이라면, 물어서 받은 거부로
      // 로그인 화면이 떠 여기서 쓰던 내용이 사라진다.
      if (lost) fallback = window.setTimeout(refreshNow, GIVE_UP);
      retry = window.setTimeout(
        open,
        Math.min(60_000, 1000 * 2 ** failures) * (0.5 + Math.random()),
      );
    });
  };
  // 보이지 않는 탭까지 연결을 차지하지 않는다. 돌아오면 다시 잇고 새로 읽는다.
  const onVisibility = () => {
    if (document.hidden) {
      clearTimeout(fallback);
      close();
    } else open();
  };
  // 모바일에서 네트워크가 돌아왔을 때 긴 재시도 간격을 기다리지 않는다.
  const online = () => {
    if (connected || document.hidden) return;
    close();
    open();
  };
  window.addEventListener('online', online);
  document.addEventListener('visibilitychange', onVisibility);
  open();
  return () => {
    window.removeEventListener('online', online);
    document.removeEventListener('visibilitychange', onVisibility);
    clearTimeout(fallback);
    close();
  };
}

const refreshLive = (queryClient: QueryClient) =>
  void queryClient.invalidateQueries({ predicate: ({ queryKey }) => LIVE_KEYS.has(queryKey[0]) });

/** target이 바뀌면(예: 직원이 다른 요청을 열면) 새로 잇는다. null이면 잇지 않는다. */
export function useLive(url: string, target: string | null, onReturn?: () => void) {
  const queryClient = useQueryClient();
  const returned = useRef(onReturn);
  useEffect(() => {
    returned.current = onReturn;
  });
  useEffect(() => {
    if (target === null) return;
    return connect({
      url,
      refresh: () => refreshLive(queryClient),
      onReturn: () => returned.current?.(),
    });
  }, [url, target, queryClient]);
}
