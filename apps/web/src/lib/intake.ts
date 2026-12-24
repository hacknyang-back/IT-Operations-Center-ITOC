import { intakeContext, myTicket, requesterTicket } from '@itoc/shared';
import { queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, apiGet } from './api';
import { pollEvery } from './live';

/** 화면을 열 때마다 새 접수 토큰을 받는다. 열려 있는 동안에는 같은 토큰을 유지해야 중복 접수가 막힌다. */
export const intakeContextQuery = queryOptions({
  queryKey: ['intake-context'],
  queryFn: () => apiGet('/api/intake/context', intakeContext),
  staleTime: Infinity,
  gcTime: 0,
  refetchOnReconnect: false,
});

export const myTicketsQuery = queryOptions({
  queryKey: ['my-tickets'],
  queryFn: () => apiGet('/api/intake/tickets', z.array(myTicket)),
  refetchInterval: pollEvery(60_000),
});

/** 브라우저가 기억한 요청을 지울 때 화면이 받아 둔 내용도 함께 지운다. */
export const cachedTickets = { queryKey: ['my-ticket'] };

export const myTicketQuery = (ticketNo: string) =>
  queryOptions({
    queryKey: [...cachedTickets.queryKey, ticketNo],
    // '이 브라우저에 없음'은 오류가 아니라 확인코드를 물을 상태다. 오류로 두면 다시 조회할 때마다 화면이 초기화된다.
    queryFn: () =>
      apiGet(`/api/intake/tickets/${encodeURIComponent(ticketNo)}`, requesterTicket).catch(
        (err: unknown) => {
          if (err instanceof ApiError && err.code === 'NOT_FOUND') return null;
          throw err;
        },
      ),
    refetchInterval: pollEvery(60_000),
  });

/** 접수를 보내는 순간 만드는 임의 값. http로 여는 개발 화면에서도 되도록 randomUUID를 쓰지 않는다. */
export const newRetryKey = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
