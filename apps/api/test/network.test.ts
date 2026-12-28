import { addressDetail, ipListItem, listOf, subnetDetail, subnetListItem } from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { assets, auditLogs, categories, employees, tickets } from '../src/db/schema.ts';
import { parseCsv } from '../src/lib/csv.ts';
import { buildTestApp, createEmployee, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
type Headers = Record<string, string>;
let admin: Headers;
let agent: Headers;
let employee: typeof employees.$inferSelect;
let assetId: number;
let subnetId: number;
// 다른 테스트·시드와 겹치지 않는 대역. 실행마다 DB가 초기화되므로 고정값을 쓴다.
const net = (n: number, host: number | string = 0) => `172.31.${n}.${host}`;

beforeAll(async () => {
  await app.ready();
  const { db } = app;
  admin = await sessionHeaders(db, (await createUser(db, { role: 'ADMIN', name: '관리자' })).id);
  agent = await sessionHeaders(db, (await createUser(db)).id);
  employee = await createEmployee(db, { name: '최주소' });
  const [asset] = await db
    .insert(assets)
    .values({ assetTag: `IP-${Date.now()}`, type: 'LAPTOP', manufacturer: 'LG', model: 'gram' })
    .returning();
  assetId = asset?.id ?? 0;
  subnetId = await createSubnet({ cidr: `${net(10)}/28`, gateway: net(10, 1) });
});
afterAll(() => app.close());

const send = (
  method: InjectOptions['method'],
  url: string,
  payload?: InjectOptions['payload'],
  headers = admin,
) => app.inject({ method, url: `/api${url}`, headers, payload });
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

async function createSubnet(values: object) {
  const res = await send('POST', '/subnets', { name: '시험망', ...values });
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id as number;
}
const subnet = async (id = subnetId) =>
  subnetDetail.parse((await send('GET', `/subnets/${id}`)).json());
const address = async (ip: string) =>
  addressDetail.parse((await send('GET', `/addresses/${ip}`)).json());
const assign = (ip: string, values: object = { purpose: '시험' }) =>
  send('POST', '/ips', { address: ip, ...values });
async function current(ip: string) {
  const found = (await address(ip)).ip;
  if (!found) throw new Error(`${ip}가 대장에 없습니다.`);
  return found;
}

describe('VLAN', () => {
  it('등록·수정하고 번호 중복을 막는다', async () => {
    const res = await send('POST', '/vlans', { vlanNo: 901, name: '시험' });
    expect(res.statusCode).toBe(201);
    const { id } = res.json();
    expect(code(await send('POST', '/vlans', { vlanNo: 901, name: '중복' }))).toBe('VLAN_TAKEN');
    expect((await send('POST', '/vlans', { vlanNo: 4095, name: '범위 밖' })).statusCode).toBe(400);
    const edit = { vlanNo: 901, name: '시험2', version: 1 };
    expect((await send('PATCH', `/vlans/${id}`, edit)).statusCode).toBe(204);
    expect(code(await send('PATCH', `/vlans/${id}`, edit))).toBe('VERSION_CONFLICT');
  });

  it('서브넷이 쓰는 VLAN은 지울 수 없다', async () => {
    const { id } = (await send('POST', '/vlans', { vlanNo: 902, name: '사용 중' })).json();
    const used = await createSubnet({ cidr: `${net(20)}/24`, vlanId: id });
    expect(code(await send('POST', `/vlans/${id}/delete`, { version: 1 }))).toBe('NETWORK_IN_USE');
    expect((await send('POST', `/subnets/${used}/delete`, { version: 1 })).statusCode).toBe(204);
    expect((await send('POST', `/vlans/${id}/delete`, { version: 1 })).statusCode).toBe(204);
  });
});

describe('서브넷', () => {
  it('겹치는 대역과 잘못된 주소를 막는다', async () => {
    const add = (values: object) => send('POST', '/subnets', { name: '시험', ...values });
    expect(code(await add({ cidr: `${net(10)}/24` }))).toBe('SUBNET_OVERLAP');
    expect(code(await add({ cidr: `${net(10)}/28` }))).toBe('SUBNET_OVERLAP');
    expect(code(await add({ cidr: `${net(30, 5)}/24` }))).toBe('SUBNET_INVALID');
    expect(code(await add({ cidr: `${net(30)}/24`, gateway: net(31, 1) }))).toBe('GATEWAY_OUTSIDE');
    expect((await add({ cidr: '172.31.300.0/24' })).statusCode).toBe(400);
    expect((await add({ cidr: 'fd00::/64' })).statusCode).toBe(400);
  });

  it('등록된 IP가 빠지도록 범위를 줄이거나 지울 수 없다', async () => {
    const id = await createSubnet({
      cidr: `${net(40)}/24`,
      dnsServers: ['10.0.0.2', '10.0.0.1'],
    });
    expect((await assign(net(40, 200))).statusCode).toBe(201);
    expect(
      code(await send('PATCH', `/subnets/${id}`, { cidr: `${net(40)}/25`, name: 'a', version: 1 })),
    ).toBe('SUBNET_EXCLUDES_IPS');
    expect(code(await send('POST', `/subnets/${id}/delete`, { version: 1 }))).toBe(
      'NETWORK_IN_USE',
    );
    const detail = await subnet(id);
    expect(detail.dnsServers).toEqual(['10.0.0.2', '10.0.0.1']);
    expect(detail).toMatchObject({ usable: 254, free: 253, counts: { ASSIGNED: 1 } });
  });

  it('수정 이력을 남긴다', async () => {
    const id = await createSubnet({ cidr: `${net(41)}/24` });
    const edit = { cidr: `${net(41)}/24`, name: '새 이름', gateway: net(41, 1), version: 1 };
    expect((await send('PATCH', `/subnets/${id}`, edit)).statusCode).toBe(204);
    expect((await subnet(id)).changes[0]).toMatchObject({
      action: 'SUBNET_UPDATE',
      before: { name: '시험망', gateway: null },
      after: { name: '새 이름', gateway: net(41, 1) },
    });
  });
});

describe('IP', () => {
  it('할당 → 변경 → 반납, 반납한 주소도 이력이 남는다', async () => {
    const ip = net(10, 2);
    const res = await assign(ip, {
      assetId,
      employeeId: employee.id,
      hostname: 'pc-1',
      macAddress: 'AA-BB-CC-00-00-02',
    });
    expect(res.statusCode, res.body).toBe(201);
    const row = await current(ip);
    expect(row).toMatchObject({
      macAddress: 'aa:bb:cc:00:00:02',
      employeeName: '최주소',
      subnetId,
    });

    const linked = (await send('GET', `/assets/${assetId}`)).json();
    expect(linked.ips).toMatchObject([{ address: ip, subnetCidr: `${net(10)}/28` }]);

    const edit = { assetId, hostname: 'pc-2', macAddress: 'aabb.cc00.0002', version: row.version };
    expect((await send('PATCH', `/ips/${row.id}`, edit)).statusCode).toBe(204);
    expect(code(await send('PATCH', `/ips/${row.id}`, edit))).toBe('VERSION_CONFLICT');
    expect(code(await send('POST', `/ips/${row.id}/release`, { version: row.version }))).toBe(
      'VERSION_CONFLICT',
    );
    const before = (await subnet()).free;
    expect(
      (await send('POST', `/ips/${row.id}/release`, { version: row.version + 1, note: '교체' }))
        .statusCode,
    ).toBe(204);
    expect((await subnet()).free).toBe(before + 1);

    const released = await address(ip);
    expect(released.ip).toBeNull();
    expect(released.events.map((e) => e.action)).toEqual(['RELEASE', 'CHANGE', 'ASSIGN']);
    expect(released.events[1]).toMatchObject({
      before: { hostname: 'pc-1', user: expect.stringContaining('최주소') },
      after: { hostname: 'pc-2', user: null },
    });
    expect(released.events[0]?.after).toEqual({ note: '교체' });
  });

  it('같은 IP를 동시에 할당하면 하나만 성공하고 막힌 시도가 기록된다', async () => {
    const ip = net(10, 3);
    const results = await Promise.all(Array.from({ length: 5 }, () => assign(ip)));
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 409, 409, 409, 409]);
    expect(results.filter((r) => r.statusCode === 409).map(code)).toEqual(
      Array(4).fill('IP_TAKEN'),
    );
    const blocked = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'IP_DUPLICATE_BLOCKED'), eq(auditLogs.entityId, ip)));
    expect(blocked).toHaveLength(4);
    expect(blocked[0]?.after).toMatchObject({ address: ip, reason: 'IP_TAKEN' });
    expect((await address(ip)).events).toHaveLength(1);
  });

  it('같은 MAC은 등록할 때도 수정할 때도 막는다', async () => {
    const macAddress = '02:00:00:00:99:01';
    expect((await assign(net(10, 4), { hostname: 'm1', macAddress })).statusCode).toBe(201);
    expect(code(await assign(net(10, 5), { hostname: 'm2', macAddress }))).toBe('MAC_TAKEN');
    expect((await assign(net(10, 5), { hostname: 'm2' })).statusCode).toBe(201);
    const row = await current(net(10, 5));
    const res = await send('PATCH', `/ips/${row.id}`, { hostname: 'm2', macAddress, version: 1 });
    expect(code(res)).toBe('MAC_TAKEN');
    const blocked = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'IP_DUPLICATE_BLOCKED'), eq(auditLogs.entityId, net(10, 5))));
    expect(blocked).toHaveLength(2);
  });

  it('쓸 수 없는 주소와 빈 할당을 거부한다', async () => {
    expect(code(await assign(net(10, 0)))).toBe('IP_NOT_USABLE');
    expect(code(await assign(net(10, 15)))).toBe('IP_NOT_USABLE');
    expect(code(await assign('203.0.113.9'))).toBe('IP_NO_SUBNET');
    expect(code(await assign(net(10, 6), {}))).toBe('IP_NEEDS_TARGET');
    expect((await assign(net(10, 6), { purpose: 'x', macAddress: 'zz' })).statusCode).toBe(400);
    expect(code(await assign(net(10, 6), { purpose: 'x', ticketNo: 'ITR-1900-0001' }))).toBe(
      'INVALID_REFERENCE',
    );
    expect((await address(net(10, 6))).ip).toBeNull();
    expect((await assign(net(10, 6), { status: 'RESERVED' })).statusCode).toBe(201);
    expect((await address(net(10, 6))).events[0]?.action).toBe('RESERVE');
  });

  it('담당자가 볼 수 없는 민감 요청의 번호는 IP 이력에도 나오지 않는다', async () => {
    const [category] = await app.db.select().from(categories).where(eq(categories.code, 'PC'));
    const created = await send('POST', '/tickets', {
      channel: 'PHONE',
      requesterName: '김직원',
      title: 'IP가 필요해요',
      categoryId: category?.id,
    });
    expect(created.statusCode, created.body).toBe(201);
    const { id, ticketNo } = created.json();
    const used = await assign(net(10, 9), { purpose: 'x', ticketNo });
    expect(used.statusCode, used.body).toBe(201);
    const seenBy = async (headers: Headers) => {
      const res = await send('GET', `/addresses/${net(10, 9)}`, undefined, headers);
      const { events } = addressDetail.parse(res.json());
      expect(events).toHaveLength(1);
      return events[0]?.ticketNo;
    };
    expect(await seenBy(agent)).toBe(ticketNo);
    await app.db.update(tickets).set({ isSensitive: true }).where(eq(tickets.id, id));
    expect(await seenBy(agent)).toBeNull();
    expect(await seenBy(admin)).toBe(ticketNo);
  });

  it('검색·내보내기가 같은 조건을 쓴다', async () => {
    await assign(net(10, 7), { hostname: 'find-me', macAddress: '02:00:00:ab:cd:07' });
    const search = async (query: string) =>
      listOf(ipListItem)
        .parse((await send('GET', `/ips?${query}`)).json())
        .items.map((i) => i.address);
    expect(await search('q=find-me')).toEqual([net(10, 7)]);
    expect(await search('q=ABCD.07')).toEqual([net(10, 7)]);
    expect(await search(`q=${net(10, 7)}`)).toEqual([net(10, 7)]);
    expect(await search(`subnetId=${subnetId}&status=RESERVED`)).toEqual([net(10, 6)]);
    const csv = await send('GET', '/ips/export?q=find-me');
    expect(parseCsv(csv.body)[1]?.cells.slice(0, 4)).toEqual([
      net(10, 7),
      '할당',
      'find-me',
      '02:00:00:ab:cd:07',
    ]);
  });

  it('담당자는 조회만 할 수 있다', async () => {
    const list = await send('GET', '/subnets', undefined, agent);
    expect(z.array(subnetListItem).parse(list.json()).length).toBeGreaterThan(0);
    expect((await send('GET', `/addresses/${net(10, 7)}`, undefined, agent)).statusCode).toBe(200);
    expect((await send('POST', '/ips', { address: net(10, 8) }, agent)).statusCode).toBe(403);
    expect((await send('POST', '/subnets', {}, agent)).statusCode).toBe(403);
  });
});
