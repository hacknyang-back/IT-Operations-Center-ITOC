import { assetDetail, employeeListItem, type ImportResult } from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assets, auditLogs, departments, employees, locations } from '../src/db/schema.ts';
import { parseCsv, toCsv } from '../src/lib/csv.ts';
import { buildTestApp, createEmployee, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
type Headers = Record<string, string>;
let admin: Headers;
let agent: Headers;
let employee: typeof employees.$inferSelect;
let departmentId: number;
let locationId: number;
const key = Date.now().toString(36);
let seq = 0;
const tag = () => `T${key}-${(seq += 1)}`;

beforeAll(async () => {
  await app.ready();
  const { db } = app;
  admin = await sessionHeaders(db, (await createUser(db, { role: 'ADMIN', name: '관리자' })).id);
  agent = await sessionHeaders(db, (await createUser(db)).id);
  const [department] = await db
    .insert(departments)
    .values({ code: `A${key}`, name: `자산-${key}` })
    .returning();
  const [location] = await db
    .insert(locations)
    .values({ building: `동-${key}` })
    .returning();
  departmentId = department?.id ?? 0;
  locationId = location?.id ?? 0;
  employee = await createEmployee(db, { name: '이사용', departmentId, locationId });
});
afterAll(() => app.close());

const send = (
  method: InjectOptions['method'],
  url: string,
  payload?: InjectOptions['payload'],
  headers = admin,
) => app.inject({ method, url: `/api${url}`, headers, payload });
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

const fields = (values: object = {}) => ({
  assetTag: tag(),
  type: 'LAPTOP',
  manufacturer: 'LG',
  model: 'gram 16',
  specs: { RAM: '16GB' },
  ...values,
});
async function create(values: object = {}): Promise<number> {
  const res = await send('POST', '/assets', fields(values));
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id;
}
async function detail(id: number) {
  const res = await send('GET', `/assets/${id}`);
  expect(res.statusCode, res.body).toBe(200);
  return assetDetail.parse(res.json());
}
async function act(id: number, action: string, body: object) {
  const { version } = await detail(id);
  return send('POST', `/assets/${id}/${action}`, { ...body, version });
}

describe('장비 대장', () => {
  it('등록하고 고치면 바뀐 항목만 전후 값으로 남는다', async () => {
    const values = fields({ serialNo: `S${key}`, acquiredOn: '2026-01-05' });
    const created = await send('POST', '/assets', values);
    const id = created.json().id as number;
    const patch = { ...values, specs: { RAM: '32GB' }, departmentId, acquiredOn: '', version: 1 };
    expect((await send('PATCH', `/assets/${id}`, patch)).statusCode).toBe(204);
    const asset = await detail(id);
    expect(asset).toMatchObject({ status: 'SPARE', acquiredOn: null, specs: { RAM: '32GB' } });
    expect(asset.changes.map((c) => c.action)).toEqual(['ASSET_UPDATE', 'ASSET_CREATE']);
    expect(asset.changes[0]).toMatchObject({
      actorName: '관리자',
      before: { 'specs.RAM': '16GB', department: null, acquiredOn: '2026-01-05' },
      after: { 'specs.RAM': '32GB', department: `자산-${key}`, acquiredOn: null },
    });
    expect(Object.keys(asset.changes[0]?.after ?? {})).toHaveLength(3);
  });

  it('같은 자산번호, 같은 제조사의 같은 시리얼, 오래된 버전, 잘못된 값은 거부한다', async () => {
    const values = fields({ serialNo: `D${key}` });
    expect((await send('POST', '/assets', values)).statusCode).toBe(201);
    expect(code(await send('POST', '/assets', values))).toBe('ASSET_TAG_TAKEN');
    expect(code(await send('POST', '/assets', { ...values, assetTag: tag() }))).toBe(
      'SERIAL_TAKEN',
    );
    const id = await create();
    expect(code(await send('PATCH', `/assets/${id}`, { ...fields(), version: 9 }))).toBe(
      'VERSION_CONFLICT',
    );
    for (const wrong of [{ assetTag: ' ' }, { type: 'PHONE' }, { acquiredOn: '2026-02-30' }])
      expect(code(await send('POST', '/assets', fields(wrong)))).toBe('VALIDATION_ERROR');
    expect(code(await send('POST', '/assets', fields({ departmentId: 999_999 })))).toBe(
      'INVALID_REFERENCE',
    );
    expect((await send('GET', '/assets/999999')).statusCode).toBe(404);
  });

  it('네트워크 장비만 추가 정보를 갖고, 유형을 바꾸면 지운다', async () => {
    const network = { role: '코어', firmware: 'v1', rackPosition: 'R1' };
    const values = fields({ type: 'SWITCH', network });
    const id = (await send('POST', '/assets', values)).json().id as number;
    expect((await detail(id)).network).toMatchObject({ role: '코어', managerName: null });
    const cleared = { ...values, network: { role: '액세스' }, version: 1 };
    await send('PATCH', `/assets/${id}`, cleared);
    expect((await detail(id)).network).toMatchObject({ role: '액세스', firmware: null });
    await send('PATCH', `/assets/${id}`, { ...values, type: 'PRINTER', version: 2 });
    expect((await detail(id)).network).toBeNull();
  });

  it('지급하면 사용자·부서·위치가 바뀌고, 회수하면 이력에 남는다', async () => {
    const id = await create();
    const assigned = await act(id, 'assign', { employeeId: employee.id, note: '신규 입사' });
    expect(assigned.statusCode, assigned.body).toBe(204);
    expect(await detail(id)).toMatchObject({
      status: 'IN_USE',
      employeeName: '이사용',
      departmentName: `자산-${key}`,
      location: `동-${key}`,
      assignments: [{ employeeName: '이사용', returnedAt: null, note: '신규 입사' }],
    });
    expect(code(await act(id, 'assign', { employeeId: employee.id }))).toBe(
      'ASSET_ALREADY_ASSIGNED',
    );
    expect(code(await act(id, 'status', { status: 'RETIRED' }))).toBe('ASSET_ALREADY_ASSIGNED');
    // 지급된 채로 수리를 맡길 수 있다.
    expect((await act(id, 'status', { status: 'REPAIR', reason: '액정' })).statusCode).toBe(204);
    expect((await detail(id)).employeeName).toBe('이사용');

    expect((await act(id, 'return', { status: 'RETIRED', note: '노후' })).statusCode).toBe(204);
    const after = await detail(id);
    expect(after).toMatchObject({ status: 'RETIRED', employeeId: null });
    expect(after.retiredOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(after.assignments[0]).toMatchObject({ returnedByName: '관리자' });
    expect(after.changes[0]).toMatchObject({
      action: 'ASSET_RETURN',
      before: { user: `이사용 (${employee.employeeNo})` },
      after: { user: null, note: '노후' },
    });
    expect(code(await act(id, 'return', {}))).toBe('ASSET_NOT_ASSIGNED');
    expect(code(await act(id, 'assign', { employeeId: employee.id }))).toBe('ASSET_NOT_AVAILABLE');
  });

  it('두 관리자가 동시에 지급하면 한 명만 성공한다', async () => {
    const id = await create();
    const other = await createEmployee(app.db);
    const results = await Promise.all(
      [employee.id, other.id].map((employeeId) =>
        send('POST', `/assets/${id}/assign`, { employeeId, version: 1 }),
      ),
    );
    expect(results.map((r) => r.statusCode).toSorted()).toEqual([204, 409]);
    expect((await detail(id)).assignments).toHaveLength(1);
  });

  it('검색과 필터가 함께 적용되고, 총 건수가 목록과 같다', async () => {
    const hostname = `host-${key}`;
    const id = await create({ hostname, departmentId });
    await act(id, 'assign', { employeeId: employee.id });
    await create({ hostname });
    const list = async (query: string) =>
      (await send('GET', `/assets?${query}`)).json() as { items: { id: number }[]; total: number };
    expect((await list(`q=${hostname}`)).total).toBe(2);
    expect(await list(`q=${hostname}&employeeId=${employee.id}`)).toMatchObject({
      items: [{ id }],
      total: 1,
    });
    expect((await list(`q=이사용&departmentId=${departmentId}`)).total).toBeGreaterThan(0);
    expect((await list('q=%25%25%25')).total).toBe(0);
    const soon = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const expiring = await create({ warrantyUntil: soon });
    const found = await list('warrantySoon=true&pageSize=200');
    expect(found.items.map((a) => a.id)).toContain(expiring);
    expect(found.total).toBe(found.items.length);
  });

  it('담당자는 조회만 할 수 있다', async () => {
    const id = await create();
    expect((await send('GET', `/assets/${id}`, undefined, agent)).statusCode).toBe(200);
    expect((await send('POST', '/assets', fields(), agent)).statusCode).toBe(403);
    const body = { ...fields(), version: 1 };
    expect((await send('PATCH', `/assets/${id}`, body, agent)).statusCode).toBe(403);
  });
});

describe('입력 검증', () => {
  it('NUL 문자가 든 본문과 검색어는 500이 아니라 400이다(보안 점검 04에서 발견)', async () => {
    const bad = 'a\u0000b';
    for (const res of [
      await send('POST', '/assets', fields({ assetTag: bad })),
      await send('POST', '/assets', fields({ specs: { [bad]: 'x' } })),
      await send('GET', `/assets?q=${encodeURIComponent(bad)}`),
      await send('GET', `/people?q=${encodeURIComponent(bad)}`),
      await send('GET', `/audit-logs?entityId=${encodeURIComponent(bad)}`, undefined, admin),
    ]) {
      expect(res.statusCode, res.body).toBe(400);
      expect(code(res)).toBe('VALIDATION_ERROR');
    }
    // 같은 값을 NUL만 빼면 정상이다.
    expect((await send('POST', '/assets', fields({ assetTag: tag() }))).statusCode).toBe(201);
  });
});

describe('CSV', () => {
  it('따옴표·줄바꿈·BOM을 읽고, 수식으로 시작하는 값은 무력화한다', () => {
    expect(parseCsv('﻿a,"b ""x"", y"\r\n"1\n2",3\r\n\r\n,,\r\n끝,')).toEqual([
      { line: 1, cells: ['a', 'b "x", y'] },
      { line: 2, cells: ['1\n2', '3'] },
      { line: 6, cells: ['끝', ''] },
    ]);
    expect(toCsv([['=1+1', -5, '-5', null, 'a,b']])).toBe('﻿\'=1+1,-5,\'-5,,"a,b"\r\n');
  });

  const upload = async (csv: string, commit: boolean, url = '/assets/import') => {
    const res = await send('POST', url, { csv, commit });
    expect(res.statusCode, res.body).toBe(200);
    return res.json() as ImportResult;
  };

  it('미리보기는 아무것도 저장하지 않고 새로 만들 부서·위치를 알려준다', async () => {
    const no = tag();
    const dept = `새부서-${key}`;
    const csv = `자산번호,유형,제조사,모델,사용자 사번,부서,건물,층\n${no},노트북,HP,Elite,${employee.employeeNo},${dept},신관-${key},2F`;
    expect(await upload(csv, false)).toEqual({
      total: 1,
      committed: false,
      problems: [],
      newDepartments: [dept],
      newLocations: [`신관-${key} 2F`],
    });
    const count = async () =>
      [
        await app.db.select().from(assets).where(eq(assets.assetTag, no)),
        await app.db.select().from(departments).where(eq(departments.name, dept)),
      ].map((rows) => rows.length);
    expect(await count()).toEqual([0, 0]);
    expect((await upload(csv, true)).committed).toBe(true);
    expect(await count()).toEqual([1, 1]);
    const [saved] = await app.db.select().from(assets).where(eq(assets.assetTag, no));
    expect(await detail(saved?.id ?? 0)).toMatchObject({
      status: 'IN_USE',
      employeeName: '이사용',
      location: `신관-${key} 2F`,
      assignments: [{ returnedAt: null }],
    });
  });

  it('한 줄이라도 문제가 있으면 줄 번호와 함께 알리고 전부 취소한다', async () => {
    const good = tag();
    const taken = tag();
    await create({ assetTag: taken });
    const csv = [
      'assetTag,type,manufacturer,model,status,employeeNo,acquiredOn',
      `${good},LAPTOP,HP,A,,,`,
      `${good},Laptop,HP,A,,,`,
      `${taken},노트북,HP,A,,,`,
      `,잘못,HP,,예비,없는사번,2026-13-01`,
    ].join('\n');
    const result = await upload(csv, true);
    expect(result.committed).toBe(false);
    expect(result.problems).toEqual([
      { line: 3, column: 'assetTag', code: 'DUPLICATE', value: good },
      { line: 4, column: 'assetTag', code: 'TAKEN', value: taken },
      { line: 5, column: 'assetTag', code: 'REQUIRED', value: '' },
      { line: 5, column: 'model', code: 'REQUIRED', value: '' },
      { line: 5, column: 'type', code: 'INVALID', value: '잘못' },
      { line: 5, column: 'acquiredOn', code: 'INVALID', value: '2026-13-01' },
      { line: 5, column: 'employeeNo', code: 'NOT_FOUND', value: '없는사번' },
    ]);
    expect(await app.db.select().from(assets).where(eq(assets.assetTag, good))).toHaveLength(0);
    expect(code(await send('POST', '/assets/import', { csv: 'a,b\n1,2', commit: true }))).toBe(
      'IMPORT_HEADER',
    );
  });

  it('내보낸 파일의 자산번호만 바꾸면 그대로 다시 올릴 수 있다', async () => {
    const no = tag();
    await create({ assetTag: no, notes: '=HYPERLINK("http://x")', model: 'A, "B"' });
    const res = await send('GET', `/assets/export?q=${no}`);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.body).toContain(`"'=HYPERLINK(""http://x"")"`);
    const next = tag();
    expect((await upload(res.body.replace(no, next), true)).problems).toEqual([]);
    const [copy] = await app.db.select().from(assets).where(eq(assets.assetTag, next));
    expect(copy).toMatchObject({ notes: '=HYPERLINK("http://x")', model: 'A, "B"' });
    const exports = await app.db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.action, 'ASSET_EXPORT'));
    expect(exports.length).toBeGreaterThan(0);
  });

  it('직원 대장도 같은 방식으로 가져오고 내보낸다', async () => {
    const no = `C${key}`;
    const csv = `사번,이름,연락처,부서,재직\n${no},박신입,내선 1,자산-${key},Y\n${no},중복,,,\n,,,,\nX${key},,,,아니오`;
    const bad = await upload(csv, true, '/employees/import');
    expect(bad.problems.map((p) => [p.line, p.column, p.code])).toEqual([
      [3, 'employeeNo', 'DUPLICATE'],
      [5, 'name', 'REQUIRED'],
      [5, 'isActive', 'INVALID'],
    ]);
    const ok = csv.split('\n').slice(0, 2).join('\n');
    expect((await upload(ok, true, '/employees/import')).committed).toBe(true);
    const [row] = await app.db.select().from(employees).where(eq(employees.employeeNo, no));
    expect(row).toMatchObject({ name: '박신입', departmentId, isActive: true });
    expect((await send('GET', `/employees/export?q=${no}`)).body).toContain('박신입');
  });
});

describe('직원 대장', () => {
  it('등록·수정·퇴직 처리를 기록하고, 퇴직자는 선택 목록에서 빠진다', async () => {
    const no = `E${key}`;
    const created = await send('POST', '/employees', { employeeNo: no, name: '최직원' });
    const { id } = created.json() as { id: number };
    expect(code(await send('POST', '/employees', { employeeNo: no, name: '중복' }))).toBe(
      'EMPLOYEE_NO_TAKEN',
    );
    const people = async () => ((await send('GET', `/people?q=${no}`)).json() as unknown[]).length;
    expect(await people()).toBe(1);
    const body = { employeeNo: no, name: '최직원', departmentId, isActive: false, version: 1 };
    expect((await send('PATCH', `/employees/${id}`, body)).statusCode).toBe(204);
    expect(code(await send('PATCH', `/employees/${id}`, body))).toBe('VERSION_CONFLICT');
    expect(await people()).toBe(0);
    expect(employeeListItem.parse((await send('GET', `/employees/${id}`)).json())).toMatchObject({
      isActive: false,
      assetCount: 0,
    });
    const [audit] = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'EMPLOYEE_UPDATE'), eq(auditLogs.entityId, String(id))));
    expect(audit?.after).toEqual({ isActive: false, department: `자산-${key}` });
    expect(
      (await send('POST', '/employees', { employeeNo: 'x', name: 'y' }, agent)).statusCode,
    ).toBe(403);
  });

  it('부서와 위치를 추가하고, 같은 이름은 거부한다', async () => {
    const name = `총무-${key}`;
    const { id } = (await send('POST', '/departments', { name })).json() as { id: number };
    expect(code(await send('POST', '/departments', { name }))).toBe('NAME_TAKEN');
    expect(
      code(await send('PATCH', `/departments/${id}`, { name: `자산-${key}`, from: name })),
    ).toBe('NAME_TAKEN');
    expect(
      (await send('PATCH', `/departments/${id}`, { name: `${name}2`, from: name })).statusCode,
    ).toBe(204);
    const place = { building: `별관-${key}`, floor: '1F' };
    expect((await send('POST', '/locations', place)).statusCode).toBe(201);
    expect(code(await send('POST', '/locations', place))).toBe('NAME_TAKEN');
  });
});

it('대장 내보내기 배치 경계에서 순서, BOM, 인용 부호와 수식 방어를 유지한다', async () => {
  const prefix = 'BULK-' + key;
  const rows = Array.from({ length: 1001 }, (_, i) => ({
    assetTag: prefix + '-' + String(i).padStart(4, '0'),
    type: 'LAPTOP' as const,
    manufacturer: 'ITOC',
    model: 'test',
    notes: i === 500 ? '=1+1' : '한글,"두 줄"\n끝',
  }));
  await app.db.insert(assets).values(rows.toReversed());
  const res = await send('GET', `/assets/export?q=${prefix}`);
  expect(res.statusCode).toBe(200);
  expect(res.body.split('\uFEFF')).toHaveLength(2);
  const data = parseCsv(res.body).slice(1);
  expect(data.map((r) => r.cells[0])).toEqual(rows.map((r) => r.assetTag));
  expect(data[500]?.cells.at(-1)).toBe("'=1+1");
  expect(data[1000]?.cells.at(-1)).toBe(rows[1000]?.notes);
});
