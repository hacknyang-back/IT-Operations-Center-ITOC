import {
  aiReport,
  dashboard,
  ipDuplicate,
  listOf,
  type Metric,
  report,
  reportExport,
  type ReportFilter,
} from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import { apiGet } from './api';
import { formatMinutes } from './format';
import { pollEvery } from './live';
import { toQuery } from './tickets';

export const dashboardQuery = queryOptions({
  queryKey: ['dashboard'],
  queryFn: () => apiGet('/api/dashboard', dashboard),
  refetchInterval: pollEvery(60_000),
});

export const reportPreviewQuery = (filter: ReportFilter) =>
  queryOptions({
    queryKey: ['report', filter],
    queryFn: () => apiGet(`/api/reports?${toQuery(filter)}`, report),
    placeholderData: keepPreviousData,
  });

export const aiReportPreviewQuery = (period: { from: string; to: string }) =>
  queryOptions({
    queryKey: ['report', 'ai', period],
    queryFn: () => apiGet(`/api/reports/ai-security?${toQuery(period)}`, aiReport),
    placeholderData: keepPreviousData,
  });

export const reportExportsQuery = queryOptions({
  queryKey: ['report-exports'],
  queryFn: () => apiGet('/api/reports/exports?pageSize=20', listOf(reportExport)),
  // 내려받기는 브라우저가 직접 하므로 끝난 때를 알 수 없다.
  refetchInterval: 15_000,
});

export const ipDuplicatesListQuery = (period: { from?: string; to?: string }) =>
  queryOptions({
    queryKey: ['ip-duplicates', period],
    queryFn: () => apiGet(`/api/ip-duplicates?${toQuery(period)}`, z.array(ipDuplicate)),
  });

export function formatMetric({ metric, value }: Metric) {
  if (value === null) return '-';
  if (metric === 'reopenRate') return `${value}%`;
  if (['workMinutes', 'leadTime', 'leadTimeP90', 'firstResponse'].includes(metric))
    return formatMinutes(value);
  return value.toLocaleString();
}
