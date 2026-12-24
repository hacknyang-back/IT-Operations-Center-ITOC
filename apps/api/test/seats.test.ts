import { type Seat, seatMap, seatMatches } from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assets,
  auditLogs,
  employees,
  ipAddresses,
  locations,
  seats,
  subnets,
} from '../src/db/schema.ts';
import { buildTestApp, createEmployee, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
const key = Date.now().toString(36);
let admin: Record<string, string>;
let agent: Record<string, string>;
let area: number;
let elsewhere: number;

beforeAll(async () => {
  await app.ready();
  admin = await sessionHeaders(app.db, (await createUser(app.db, { role: 'ADMIN' })).id);
  agent = await sessionHeaders(app.db, (await createUser(app.db)).id);
  const place = async (room: string) => {
    const [row] = await app.db.insert(locations).values({ building: key, room }).returning();
    return row?.id ?? 0;
  };
  area = await place('A');
  elsewhere = await place('B');
});
afterAll(() => app.close());

const send = (method: InjectOptions['method'], url: string, payload?: object, headers = admin) =>
  app.inject({ method, url: `/api${url}`, headers, payload });
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
const map = async () => seatMap.parse((await send('GET', '/seats', undefined, agent)).json());
const seatOf = async (id: number) => {
  const found = (await map()).seats.find((s) => s.id === id);
  if (!found) throw new Error('자리가 없습니다.');
  return found;
};
const add = async (label: string, x: number, y: number, locationId = area) => {
  const res = await send('POST', '/seats', { locationId, label, x, y });
  expect(res.statusCode, res.body).toBe(201);
  return seatOf(res.json().id);
};
const edit = (s: Seat, values: object) =>
  send('PATCH', `/seats/${s.id}`, {
    label: s.label,
    x: s.x,
    y: s.y,
    employeeId: s.employee?.id ?? null,
    assetId: s.assetId,
    version: s.version,
    ...values,
  });

describe('자리 배치도', () => {
  it('직원을 앉히면 쓰는 장비와 IP가 대장에서 따라오고, 무엇으로 찾아도 그 자리가 나온다', async () => {
    const person = await createEmployee(app.db, { name: '한자리', locationId: elsewhere });
    const [pc] = await app.db
      .insert(assets)
      .values({
        assetTag: `ST-${key}`,
        type: 'LAPTOP',
        manufacturer: 'LG',
        model: 'gram',
        status: 'IN_USE',
        currentEmployeeId: person.id,
      })
      .returning();
    const [net] = await app.db
      .insert(subnets)
      .values({ cidr: '10.253.0.0/24', name: 'seat-test' })
      .returning();
    await app.db.insert(ipAddresses).values({
      subnetId: net?.id ?? 0,
      address: '10.253.0.7',
      status: 'ASSIGNED',
      assetId: pc?.id,
    });
    const seat = await add('찾기-1', 0, 9);
    expect((await edit(seat, { employeeId: person.id })).statusCode).toBe(204);
    const found = await seatOf(seat.id);
    expect(found.devices).toMatchObject([{ id: pc?.id, ips: ['10.253.0.7'] }]);
    for (const q of ['한자리', person.employeeNo, `st-${key}`, '10.253.0.7', '찾기-1', '한 자리'])
      expect([q, seatMatches(found, q)]).toEqual([q, true]);
    expect(seatMatches(found, '10.253.0.8')).toBe(false);
    expect(seatMatches(found, ' ')).toBe(false);
    // 직원 대장의 위치도 함께 바뀌고 기록이 남는다.
    const [moved] = await app.db.select().from(employees).where(eq(employees.id, person.id));
    expect(moved).toMatchObject({ locationId: area, version: person.version + 1 });
    const logs = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'EMPLOYEE_UPDATE'), eq(auditLogs.entityId, `${person.id}`)));
    expect(logs).toHaveLength(1);
  });

  it('다른 자리에 있던 사람을 고르면 옛 자리를 비우고 옮긴다. 동시에 해도 자리는 하나다', async () => {
    const person = await createEmployee(app.db);
    const [a, b, c] = [
      await add('옮김-1', 1, 9),
      await add('옮김-2', 2, 9),
      await add('옮김-3', 3, 9),
    ];
    await edit(a, { employeeId: person.id });
    const results = await Promise.all([b, c].map((s) => edit(s, { employeeId: person.id })));
    expect(results.map((r) => r.statusCode).sort()).toContain(204);
    const holding = await app.db.select().from(seats).where(eq(seats.employeeId, person.id));
    expect(holding).toHaveLength(1);
    expect((await seatOf(a.id)).employee).toBeNull();
  });

  it('늦은 저장, 같은 칸, 같은 이름, 칸 밖은 거부한다', async () => {
    const [a, b] = [await add('막음-1', 4, 9), await add('막음-2', 5, 9)];
    expect(code(await edit(a, { x: b.x }))).toBe('SEAT_CELL_TAKEN');
    expect(code(await edit(a, { label: b.label }))).toBe('SEAT_LABEL_TAKEN');
    expect(code(await edit(a, { x: 12 }))).toBe('VALIDATION_ERROR');
    expect((await edit(a, { x: 6 })).statusCode).toBe(204);
    expect(code(await edit(a, { x: 7 }))).toBe('VERSION_CONFLICT');
    expect(code(await send('POST', `/seats/${a.id}/delete`, { version: a.version }))).toBe(
      'VERSION_CONFLICT',
    );
  });

  it('퇴사하거나 대장에서 위치를 옮기면 자리가 빈다', async () => {
    for (const change of [{ isActive: false }, { locationId: elsewhere }]) {
      const person = await createEmployee(app.db, { locationId: area });
      const seat = await add(`비움-${Object.keys(change)[0]}`, change.locationId ? 7 : 8, 9);
      await edit(seat, { employeeId: person.id });
      const res = await send('PATCH', `/employees/${person.id}`, {
        employeeNo: person.employeeNo,
        name: person.name,
        locationId: area,
        isActive: true,
        version: person.version,
        ...change,
      });
      expect(res.statusCode, res.body).toBe(204);
      expect((await seatOf(seat.id)).employee).toBeNull();
    }
  });

  it('위치를 보내지 않고 직원을 고치면 자리는 그대로다', async () => {
    const person = await createEmployee(app.db, { locationId: area });
    const seat = await add('그대로', 5, 8);
    await edit(seat, { employeeId: person.id });
    const res = await send('PATCH', `/employees/${person.id}`, {
      employeeNo: person.employeeNo,
      name: '바꾼 이름',
      isActive: true,
      version: person.version,
    });
    expect(res.statusCode, res.body).toBe(204);
    expect((await seatOf(seat.id)).employee?.name).toBe('바꾼 이름');
  });

  it('자리가 없는 사람을 빈 칸에 차례로 놓는다', async () => {
    const [room] = await app.db.insert(locations).values({ building: key, room: 'C' }).returning();
    const locationId = room?.id ?? 0;
    for (let i = 0; i < 14; i += 1) await createEmployee(app.db, { locationId });
    await createEmployee(app.db, { locationId, isActive: false });
    await add('A-1', 3, 0, locationId); // 이름이 겹칠 자리
    const fill = await send('POST', '/seats/fill', { locationId });
    expect(fill.json()).toEqual({ seated: 14 });
    const placed = (await map()).seats.filter((s) => s.locationId === locationId);
    expect(placed.filter((s) => s.employee)).toHaveLength(14);
    expect(new Set(placed.map((s) => `${s.x},${s.y}`)).size).toBe(placed.length);
    expect((await send('POST', '/seats/fill', { locationId })).json()).toEqual({ seated: 0 });
  });

  it('사람에게 지급한 장비는 자리에 따로 놓을 수 없다', async () => {
    const person = await createEmployee(app.db);
    const asset = (tag: string, currentEmployeeId?: number) =>
      app.db
        .insert(assets)
        .values({
          assetTag: `${tag}-${key}`,
          type: 'PRINTER',
          manufacturer: 'HP',
          model: 'M1',
          status: 'IN_USE',
          currentEmployeeId,
        })
        .returning();
    const [[held], [shared]] = [await asset('SP1', person.id), await asset('SP2')];
    const seat = await add('장비-1', 9, 9);
    expect(code(await edit(seat, { assetId: held?.id }))).toBe('INVALID_REFERENCE');
    expect((await edit(seat, { assetId: shared?.id })).statusCode).toBe(204);
    expect((await seatOf(seat.id)).devices.map((d) => d.id)).toEqual([shared?.id]);
  });
});
