import {
  agent,
  category,
  listOf,
  notificationList,
  person,
  similarTicket,
  ticketDetail,
  ticketListItem,
  type TicketListQuery,
} from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Option } from '@/components/search-select';
import { apiGet } from './api';

/** undefined인 조건은 빼고 쿼리 문자열로 만든다. */
export function toQuery(params: object): string {
  const entries = Object.entries(params).filter(([, v]) => v !== undefined && v !== '');
  return new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
}

export const ticketsQuery = (search: TicketListQuery) =>
  queryOptions({
    queryKey: ['tickets', search],
    queryFn: () => apiGet(`/api/tickets?${toQuery(search)}`, listOf(ticketListItem)),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });

export const ticketQuery = (id: number) =>
  queryOptions({
    queryKey: ['ticket', id],
    queryFn: () => apiGet(`/api/tickets/${id}`, ticketDetail),
    refetchInterval: 30_000, // 같은 요청을 함께 보는 담당자의 답변과 변경이 보이게 한다.
  });

export const similarQuery = (id: number) =>
  queryOptions({
    queryKey: ['similar', id],
    queryFn: () => apiGet(`/api/tickets/${id}/similar`, z.array(similarTicket)),
  });

export const categoriesQuery = queryOptions({
  queryKey: ['categories'],
  queryFn: () => apiGet('/api/categories', z.array(category)),
});
export const agentsQuery = queryOptions({
  queryKey: ['agents'],
  queryFn: () => apiGet('/api/agents', z.array(agent)),
});
export const departmentsQuery = queryOptions({
  queryKey: ['departments'],
  queryFn: () => apiGet('/api/departments', z.array(z.object({ id: z.int(), name: z.string() }))),
});

export const notificationsQuery = queryOptions({
  queryKey: ['notifications'],
  queryFn: () => apiGet('/api/notifications', notificationList),
  refetchInterval: 60_000,
});

export async function searchPeople(q: string): Promise<Option[]> {
  const people = await apiGet(`/api/people?${toQuery({ q })}`, z.array(person));
  return people.map((p) => ({
    id: p.id,
    label: p.name,
    detail: [p.employeeNo, p.departmentName].filter(Boolean).join(' · '),
  }));
}
