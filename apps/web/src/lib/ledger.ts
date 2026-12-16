import {
  assetDetail,
  assetListItem,
  type AssetListQuery,
  employeeListItem,
  type EmployeeListQuery,
  listOf,
  type Place,
  place,
} from '@itoc/shared';
import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { z } from 'zod';
import type { Option } from '@/components/search-select';
import { apiGet } from './api';
import { toQuery } from './tickets';

export const assetsQuery = (search: Partial<AssetListQuery>) =>
  queryOptions({
    queryKey: ['assets', search],
    queryFn: () => apiGet(`/api/assets?${toQuery(search)}`, listOf(assetListItem)),
    placeholderData: keepPreviousData,
  });

export const assetQuery = (id: number) =>
  queryOptions({
    queryKey: ['asset', id],
    queryFn: () => apiGet(`/api/assets/${id}`, assetDetail),
  });

export const employeesQuery = (search: EmployeeListQuery) =>
  queryOptions({
    queryKey: ['employees', search],
    queryFn: () => apiGet(`/api/employees?${toQuery(search)}`, listOf(employeeListItem)),
    placeholderData: keepPreviousData,
  });

export const locationsQuery = queryOptions({
  queryKey: ['locations'],
  queryFn: () => apiGet('/api/locations', z.array(place)),
});

export const placeLabel = (p: Place) => [p.building, p.floor, p.room].filter(Boolean).join(' ');

export async function searchAssets(q: string): Promise<Option[]> {
  const { items } = await apiGet(
    `/api/assets?${toQuery({ q, pageSize: 20 })}`,
    listOf(assetListItem),
  );
  return items.map((a) => ({
    id: a.id,
    label: a.assetTag,
    detail: [a.model, a.employeeName, a.location].filter(Boolean).join(' · '),
  }));
}
