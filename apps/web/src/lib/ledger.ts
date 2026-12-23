import {
  addressDetail,
  assetDetail,
  assetListItem,
  type AssetListQuery,
  employeeListItem,
  type EmployeeListQuery,
  type IpListQuery,
  ipListItem,
  listOf,
  type Place,
  place,
  subnetDetail,
  subnetListItem,
  vlan,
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
    refetchInterval: 60_000,
  });

export const employeesQuery = (search: EmployeeListQuery) =>
  queryOptions({
    queryKey: ['employees', search],
    queryFn: () => apiGet(`/api/employees?${toQuery(search)}`, listOf(employeeListItem)),
    placeholderData: keepPreviousData,
  });

export const employeeQuery = (id: number) =>
  queryOptions({
    queryKey: ['employee', id],
    queryFn: () => apiGet(`/api/employees/${id}`, employeeListItem),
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

export const vlansQuery = queryOptions({
  queryKey: ['vlans'],
  queryFn: () => apiGet('/api/vlans', z.array(vlan)),
});

export const subnetsQuery = queryOptions({
  queryKey: ['subnets'],
  queryFn: () => apiGet('/api/subnets', z.array(subnetListItem)),
});

export const subnetQuery = (id: number) =>
  queryOptions({
    queryKey: ['subnet', id],
    queryFn: () => apiGet(`/api/subnets/${id}`, subnetDetail),
    refetchInterval: 60_000,
  });

export const ipsQuery = (search: IpListQuery) =>
  queryOptions({
    queryKey: ['ips', search],
    queryFn: () => apiGet(`/api/ips?${toQuery(search)}`, listOf(ipListItem)),
    placeholderData: keepPreviousData,
  });

export const addressQuery = (address: string) =>
  queryOptions({
    queryKey: ['address', address],
    queryFn: () => apiGet(`/api/addresses/${address}`, addressDetail),
    refetchInterval: 60_000,
  });
