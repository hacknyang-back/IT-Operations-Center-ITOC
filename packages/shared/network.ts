import { z } from 'zod';
import { change } from './assets.ts';
import { id, line, optionalLine, paging, version } from './common.ts';
import { IP_STATUSES } from './enums.ts';
import { assetIp } from './tickets.ts';

// ── IPv4 계산(서버와 화면 공용) ──

export const ipToInt = (ip: string) => ip.split('.').reduce((n, part) => n * 256 + Number(part), 0);
export const intToIp = (n: number) =>
  [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');

/** 서브넷의 첫 주소·마지막 주소와, 장비에 줄 수 있는 주소 범위 */
export function ipRange(cidr: string) {
  const [address = '', bits = '32'] = cidr.split('/');
  const size = 2 ** (32 - Number(bits));
  const start = Math.floor(ipToInt(address) / size) * size;
  // /31·/32에는 네트워크·브로드캐스트 주소가 따로 없다.
  const reserved = size > 2 ? 1 : 0;
  return {
    start,
    size,
    first: start + reserved,
    last: start + size - 1 - reserved,
    usable: size - reserved * 2,
  };
}

/** 10.10.10.5/24처럼 호스트 부분이 남아 있으면 false. PostgreSQL cidr이 거부하는 값이다. */
export const isNetworkAddress = (cidr: string) =>
  ipToInt(cidr.split('/')[0] ?? '') === ipRange(cidr).start;

/** 대장에 없는 가장 앞 주소들. 게이트웨이는 등록하지 않았어도 뺀다. */
export function freeAddresses(
  subnet: { cidr: string; gateway: string | null },
  registered: readonly string[],
  limit: number,
) {
  const used = new Set([...registered, subnet.gateway]);
  const { first, last } = ipRange(subnet.cidr);
  const free: string[] = [];
  for (let n = first; n <= last && free.length < limit; n += 1) {
    const address = intToIp(n);
    if (!used.has(address)) free.push(address);
  }
  return free;
}

// ── VLAN·서브넷 ──

const ipv4 = z.ipv4();
const optionalIp = z
  .union([z.literal('').transform(() => null), ipv4])
  .nullish()
  .transform((v) => v ?? null);

export const vlanFields = z.object({
  vlanNo: z.coerce.number().int().min(1).max(4094),
  name: line(100),
  description: optionalLine(500),
});
export const updateVlanRequest = vlanFields.extend({ version });
export const vlan = z.object({
  id: z.int(),
  vlanNo: z.int(),
  name: z.string(),
  description: z.string().nullable(),
  subnetCount: z.int(),
  version: z.int(),
});
export type Vlan = z.infer<typeof vlan>;

export const subnetFields = z.object({
  cidr: z.cidrv4(),
  name: line(100),
  vlanId: id.nullish(),
  gateway: optionalIp,
  dnsServers: z.array(ipv4).max(4).default([]),
  locationId: id.nullish(),
  purpose: optionalLine(100),
});
export type SubnetFields = z.input<typeof subnetFields>;
export const updateSubnetRequest = subnetFields.extend({ version });
export const versionRequest = z.object({ version });

export const subnetListItem = z.object({
  id: z.int(),
  cidr: z.string(),
  name: z.string(),
  purpose: z.string().nullable(),
  vlanId: z.int().nullable(),
  vlanNo: z.int().nullable(),
  vlanName: z.string().nullable(),
  location: z.string().nullable(),
  /** 줄 수 있는 주소 수와, 대장에 등록된 상태별 수. 미할당 = usable - 등록 합계 */
  usable: z.int(),
  counts: z.record(z.enum(IP_STATUSES), z.int()),
  free: z.int(),
});
export type SubnetListItem = z.infer<typeof subnetListItem>;

// ── IP ──

export const ipFilter = z.object({
  q: z.coerce.string().trim().max(100).optional(),
  status: z.enum(IP_STATUSES).optional(),
  subnetId: id.optional(),
});
export type IpFilter = z.infer<typeof ipFilter>;
export const ipListQuery = ipFilter.extend(paging.shape);
export type IpListQuery = z.infer<typeof ipListQuery>;

export const ipListItem = assetIp.extend({
  hostname: z.string().nullable(),
  macAddress: z.string().nullable(),
  assetId: z.int().nullable(),
  assetTag: z.string().nullable(),
  employeeId: z.int().nullable(),
  employeeNo: z.string().nullable(),
  employeeName: z.string().nullable(),
  purpose: z.string().nullable(),
  note: z.string().nullable(),
  version: z.int(),
});
export type IpListItem = z.infer<typeof ipListItem>;

export const subnetDetail = subnetListItem.extend({
  gateway: z.string().nullable(),
  dnsServers: z.array(z.string()),
  locationId: z.int().nullable(),
  version: z.int(),
  ips: z.array(ipListItem),
  changes: z.array(change),
});
export type SubnetDetail = z.infer<typeof subnetDetail>;

/** aa-bb-…, aabb.ccdd.eeff 등 장비마다 다른 표기를 받아 aa:bb:…로 맞춘다. */
const mac = z
  .string()
  .transform((v) => v.replace(/[\s:.-]/g, '').toLowerCase())
  .pipe(z.union([z.literal(''), z.hex().length(12)]))
  .transform((v) => v.match(/../g)?.join(':') ?? null)
  .nullish()
  .transform((v) => v ?? null);

export const ipFields = z.object({
  status: z.enum(IP_STATUSES).default('ASSIGNED'),
  hostname: optionalLine(100),
  macAddress: mac,
  assetId: id.nullish(),
  employeeId: id.nullish(),
  purpose: optionalLine(100),
  note: optionalLine(500),
  /** 요청을 처리하다 바꿨으면 이력에 함께 남긴다. */
  ticketNo: optionalLine(30),
});
export const createIpRequest = ipFields.extend({ address: ipv4 });
export const updateIpRequest = ipFields.extend({ version });
export const releaseIpRequest = z.object({
  version,
  note: optionalLine(500),
  ticketNo: optionalLine(30),
});

export const addressParams = z.object({ address: ipv4 });
/** 주소 하나의 현재 상태와 이력. 반납해서 대장에 없는 주소도 이력은 남는다. */
export const addressDetail = z.object({
  address: z.string(),
  ip: ipListItem.nullable(),
  events: z.array(change.extend({ ticketNo: z.string().nullable() })),
});
export type AddressDetail = z.infer<typeof addressDetail>;
