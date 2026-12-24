import { type AuditListQuery, auditListResponse, settings, userListItem } from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { apiGet } from './api';
import { toQuery } from './tickets';

export const usersQuery = queryOptions({
  queryKey: ['users'],
  queryFn: () => apiGet('/api/users', z.array(userListItem)),
});

export const settingsQuery = queryOptions({
  queryKey: ['settings'],
  queryFn: () => apiGet('/api/settings', settings),
});

export const auditQuery = (search: AuditListQuery) =>
  queryOptions({
    queryKey: ['audit', search],
    queryFn: () => apiGet(`/api/audit-logs?${toQuery(search)}`, auditListResponse),
    placeholderData: keepPreviousData,
  });
