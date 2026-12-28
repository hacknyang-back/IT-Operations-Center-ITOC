import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { notificationList, type TicketDetail, ticketDetail } from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assets,
  attachments,
  auditLogs,
  categories,
  departments,
  employees,
  ipAddresses,
  locations,
  subnets,
  ticketEvents,
  tickets,
  users,
} from '../src/db/schema.ts';
import { autoCloseTickets } from '../src/modules/tickets/service.ts';
import {
  attachmentDir,
  buildTestApp,
  createEmployee,
  createUser,
  sessionHeaders,
} from './helpers.ts';

const app = buildTestApp();
type Headers = Record<string, string>;
let employee: typeof employees.$inferSelect;
let agentUser: typeof users.$inferSelect;
let agent2User: typeof users.$inferSelect;
let as: Record<'agent' | 'agent2' | 'lead', Headers>;
let pcCategory: number;
let accountCategory: number;
let inspection: number;
let myPc: number;
let othersPc: number;
let printer: number;
const key = Date.now().toString(36);

beforeAll(async () => {
  await app.ready();
  const { db } = app;
  const [department] = await db
    .insert(departments)
    .values({ code: key, name: `부서-${key}` })
    .returning();
  const [location] = await db.insert(locations).values({ building: key }).returning();
  const place = { departmentId: department?.id, locationId: location?.id };
  employee = await createEmployee(db, { name: '김직원', phone: '내선 1234', ...place });
  const other = await createEmployee(db);
  agentUser = await createUser(db, { name: '박담당', role: 'AGENT' });
  agent2User = await createUser(db, { role: 'AGENT' });
  const lead = await createUser(db, { role: 'LEAD' });
  as = {
    agent: await sessionHeaders(db, agentUser.id),
    agent2: await sessionHeaders(db, agent2User.id),
    lead: await sessionHeaders(db, lead.id),
  };
  const idOf = async (code: string) => {
    const [row] = await db.select().from(categories).where(eq(categories.code, code));
    if (!row) throw new Error(code);
    return row.id;
  };
  pcCategory = await idOf('PC');
  accountCategory = await idOf('ACCOUNT');
  inspection = await idOf('INSPECTION');
  const asset = async (tag: string, values: Partial<typeof assets.$inferInsert>) => {
    const [row] = await db
      .insert(assets)
      .values({
        assetTag: `${tag}-${key}`,
        type: 'LAPTOP',
        manufacturer: 'LG',
        model: 'gram',
        status: 'IN_USE',
        ...values,
      })
      .returning();
    if (!row) throw new Error(tag);
    return row.id;
  };
  myPc = await asset('PC1', { currentEmployeeId: employee.id });
  othersPc = await asset('PC2', { currentEmployeeId: other.id });
  printer = await asset('PR1', { type: 'PRINTER', locationId: location?.id });
  const [subnet] = await db
    .insert(subnets)
    .values({ cidr: '10.251.0.0/24', name: 'ticket-test' })
    .returning();
  await db.insert(ipAddresses).values({
    subnetId: subnet?.id ?? 0,
    address: '10.251.0.10',
    status: 'ASSIGNED',
    assetId: myPc,
  });
});
afterAll(() => app.close());

const send = (
  method: InjectOptions['method'],
  url: string,
  headers: Headers,
  payload?: InjectOptions['payload'],
) => app.inject({ method, url: `/api${url}`, headers, payload });
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;

const request = (values: object = {}) => ({
  title: '노트북이 켜지지 않아요',
  description: '전원 버튼을 눌러도 반응이 없습니다.',
  categoryId: pcCategory,
  channel: 'PHONE',
  employeeId: employee.id,
  ...values,
});
async function create(values: object = {}, headers = as.lead): Promise<number> {
  const res = await send('POST', '/tickets', headers, request(values));
  expect(res.statusCode, res.body).toBe(201);
  return res.json().id;
}
async function detail(id: number, headers = as.agent): Promise<TicketDetail> {
  const res = await send('GET', `/tickets/${id}`, headers);
  expect(res.statusCode, res.body).toBe(200);
  return ticketDetail.parse(res.json());
}
async function assign(id: number, assigneeId = agentUser.id) {
  const { version } = await detail(id, as.lead);
  const res = await send('POST', `/tickets/${id}/assignee`, as.lead, { assigneeId, version });
  expect(res.statusCode, res.body).toBe(204);
}
async function move(id: number, headers: Headers, body: object) {
  const { version } = await detail(id, as.lead);
  return send('POST', `/tickets/${id}/transitions`, headers, { ...body, version });
}
async function resolve(id: number) {
  await assign(id);
  expect((await move(id, as.agent, { to: 'IN_PROGRESS' })).statusCode).toBe(204);
  const res = await move(id, as.agent, { to: 'RESOLVED', resolution: '전원부 교체' });
  expect(res.statusCode, res.body).toBe(204);
}
const notices = async (headers: Headers) =>
  notificationList.parse((await send('GET', '/notifications', headers)).json());

describe('요청 등록', () => {
  it('번호·목표시간·요청 당시 부서와 장비를 저장하고 첫 이력을 남긴다', async () => {
    const t = await detail(await create({ assetIds: [myPc, printer], contactPhone: ' ' }));
    expect(t).toMatchObject({
      kind: 'REQUEST',
      status: 'NEW',
      priority: 'P3',
      requesterName: '김직원',
      departmentName: `부서-${key}`,
      contactPhone: null,
    });
    expect(t.ticketNo).toMatch(/^REQ-\d{4}-\d{5}$/);
    expect((t.dueAt as Date).getTime() - t.createdAt.getTime()).toBe(3 * 24 * 3_600_000);
    expect(t.assets.map((a) => a.id).toSorted()).toEqual([myPc, printer].toSorted());
    expect(t.events.map((e) => e.type)).toEqual(['CREATED']);
  });

  it('동시에 등록해도 번호가 겹치지 않는다', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => send('POST', '/tickets', as.agent, request())),
    );
    expect(new Set(results.map((r) => r.json().ticketNo)).size).toBe(20);
  });

  it('빈 제목, 다른 종류의 분류, 남의 장비, 요청자 누락은 거부한다', async () => {
    const post = (values: object) => send('POST', '/tickets', as.agent, request(values));
    expect(code(await post({ title: '   ' }))).toBe('VALIDATION_ERROR');
    expect(code(await post({ categoryId: inspection }))).toBe('INVALID_REFERENCE');
    expect(code(await post({ assetIds: [othersPc] }))).toBe('INVALID_REFERENCE');
    expect(code(await post({ employeeId: undefined }))).toBe('VALIDATION_ERROR');
    expect(code(await post({ employeeId: 99_999_999 }))).toBe('INVALID_REFERENCE');
    expect(
      code(await post({ employeeId: undefined, requesterName: '홍길동', departmentId: 999_999 })),
    ).toBe('INVALID_REFERENCE');
  });

  it('대장에 없는 사람은 이름으로 등록하고 나중에 직원과 연결한다', async () => {
    const id = await create({
      employeeId: undefined,
      requesterName: '신입사원',
      channel: 'IN_PERSON',
    });
    expect(await detail(id)).toMatchObject({
      requesterId: null,
      requesterName: '신입사원',
      channel: 'IN_PERSON',
    });
    const unlinked = await send('GET', '/tickets?unlinked=true&pageSize=200', as.agent);
    expect(unlinked.json().items.map((t: { id: number }) => t.id)).toContain(id);
    const body = { employeeId: employee.id, version: 1 };
    expect((await send('POST', `/tickets/${id}/requester`, as.agent, body)).statusCode).toBe(204);
    const linked = await detail(id);
    expect(linked).toMatchObject({
      requesterName: '김직원',
      requesterPhone: '내선 1234',
      departmentName: `부서-${key}`,
    });
    expect(linked.events.at(-1)).toMatchObject({
      type: 'REQUESTER',
      fromValue: '신입사원',
      toValue: '김직원',
    });
  });

  it('자체 업무는 IT팀만 등록하며 예정일이 목표가 된다', async () => {
    const body = {
      title: '서버실 점검',
      description: '월간',
      categoryId: inspection,
      priority: 'P3',
      scheduledFor: '2030-01-15',
      assigneeId: agentUser.id,
    };
    const res = await send('POST', '/tickets/internal', as.lead, body);
    expect(res.statusCode, res.body).toBe(201);
    const t = await detail(res.json().id);
    expect(t).toMatchObject({ kind: 'INTERNAL', status: 'ASSIGNED', requesterName: null });
    expect(t.dueAt?.toISOString()).toBe('2030-01-15T14:59:59.000Z');
  });
});

describe('조회 범위', () => {
  it('민감 요청은 배정된 담당자와 팀장만 본다', async () => {
    const id = await create({ isSensitive: true });
    expect((await send('GET', `/tickets/${id}`, as.agent)).statusCode).toBe(404);
    await assign(id);
    expect((await detail(id, as.agent)).isSensitive).toBe(true);
    expect((await send('GET', `/tickets/${id}`, as.agent2)).statusCode).toBe(404);
    const list = await send('GET', `/tickets?requester=${employee.id}&pageSize=200`, as.agent2);
    expect(list.json().items.map((t: { id: number }) => t.id)).not.toContain(id);
  });

  it('민감 요청을 대신 등록한 담당자는 다른 사람이 맡을 때까지만 본다', async () => {
    const id = await create({ isSensitive: true }, as.agent2);
    expect((await detail(id, as.agent2)).isSensitive).toBe(true);
    await assign(id);
    expect((await send('GET', `/tickets/${id}`, as.agent2)).statusCode).toBe(404);
    expect((await detail(id, as.agent)).isSensitive).toBe(true);
  });

  it('민감 요청의 담당자가 바뀌면 이전 담당자가 발급한 확인코드는 쓸 수 없다', async () => {
    const reissueThenReassign = async (isSensitive: boolean) => {
      const id = await create({ isSensitive });
      await assign(id);
      const { version, ticketNo } = await detail(id);
      const reissued = await send('POST', `/tickets/${id}/access-code`, as.agent, { version });
      const { accessCode } = reissued.json();
      await assign(id, agent2User.id);
      const access = await app.inject({
        method: 'POST',
        url: '/api/intake/access',
        headers: { 'x-itoc-client': 'web' },
        payload: { ticketNo, accessCode, remember: false },
      });
      const { events } = await detail(id, as.lead);
      const codes = events.filter((e) => e.type === 'ACCESS_CODE').map((e) => e.toValue);
      return { status: access.statusCode, codes };
    };
    expect(await reissueThenReassign(true)).toEqual({ status: 403, codes: [null, 'REVOKED'] });
    expect(await reissueThenReassign(false)).toEqual({ status: 204, codes: [null] });
  });

  it('민감 요청을 대신 등록한 담당자가 받은 확인코드는 다른 사람이 맡으면 쓸 수 없다', async () => {
    const afterAssign = async (isSensitive: boolean, assigneeId: number) => {
      const res = await send('POST', '/tickets', as.agent2, request({ isSensitive }));
      const { id, ticketNo, accessCode } = res.json();
      await assign(id, assigneeId);
      const access = await app.inject({
        method: 'POST',
        url: '/api/intake/access',
        headers: { 'x-itoc-client': 'web' },
        payload: { ticketNo, accessCode, remember: false },
      });
      return access.statusCode;
    };
    expect(await afterAssign(true, agentUser.id)).toBe(403);
    expect(await afterAssign(true, agent2User.id)).toBe(204);
    expect(await afterAssign(false, agentUser.id)).toBe(204);
  });

  it('더 볼 수 없게 된 민감 요청의 알림은 보이지 않는다', async () => {
    const title = `잘못 배정한 민감 요청 ${key}`;
    const id = await create({ isSensitive: true, title });
    await assign(id, agent2User.id);
    const before = await notices(as.agent2);
    expect(before.items.filter((n) => n.ticketId === id)).toHaveLength(1);
    await assign(id);
    const after = await notices(as.agent2);
    expect(JSON.stringify(after)).not.toContain(title);
    expect(after.unread).toBe(before.unread - 1);
    expect((await notices(as.agent)).items.filter((n) => n.ticketId === id)).toHaveLength(1);
  });

  it('장비의 다른 요청은 최근 5건만 보인다', async () => {
    const ids: number[] = [];
    for (let i = 0; i < 7; i++) ids.push(await create({ assetIds: [printer] }));
    const t = await detail(ids[6] ?? 0);
    expect(t.assets[0]?.history.map((h) => h.id)).toEqual(ids.slice(1, 6).toReversed());
  });

  it('상세에서 요청 → 장비 → IP·서브넷이 한 번에 보인다', async () => {
    const first = await create({ assetIds: [myPc] });
    const t = await detail(await create({ assetIds: [myPc] }));
    expect(t.assets[0]).toMatchObject({
      id: myPc,
      userName: '김직원',
      ips: [{ address: '10.251.0.10', subnetCidr: '10.251.0.0/24' }],
    });
    expect(t.assets[0]?.history.map((h) => h.id)).toContain(first);
  });

  it('검색·상태·담당자 조건이 함께 적용되고 % 같은 문자는 글자로 찾는다', async () => {
    const id = await create({ title: `디스크 100%_${key}` });
    await assign(id);
    const find = async (query: string) =>
      (await send('GET', `/tickets?${query}`, as.agent))
        .json()
        .items.map((t: { id: number }) => t.id);
    const q = encodeURIComponent(`100%_${key}`);
    expect(await find(`q=${q}&status=OPEN&assignee=me`)).toEqual([id]);
    expect(await find(`q=${q}&assignee=none`)).toEqual([]);
    expect(await find(`q=${encodeURIComponent(`100__${key}`)}`)).toEqual([]);
    const { ticketNo } = await detail(id);
    expect(await find(`q=${ticketNo}`)).toEqual([id]);
  });
});

describe('처리 흐름', () => {
  it('배정 → 처리 → 해결 → 재오픈 → 해결이 이력·알림과 함께 남는다', async () => {
    const id = await create();
    await resolve(id);
    expect(await detail(id)).toMatchObject({
      status: 'RESOLVED',
      resolutionSummary: '전원부 교체',
    });
    // 직원이 전화로 재발생을 알리면 IT팀이 다시 연다. 사유는 반드시 남긴다.
    expect(code(await move(id, as.lead, { to: 'IN_PROGRESS' }))).toBe('REASON_REQUIRED');
    const reopened = await move(id, as.lead, { to: 'IN_PROGRESS', reason: '또 꺼진다고 전화 옴' });
    expect(reopened.statusCode).toBe(204);
    expect(await detail(id)).toMatchObject({ reopenCount: 1, resolvedAt: null });
    await move(id, as.agent, { to: 'RESOLVED', resolution: '메인보드 교체' });
    // 종결은 요청자의 확인이거나 자동 종결이다.
    expect(code(await move(id, as.agent, { to: 'CLOSED' }))).toBe('TRANSITION_NOT_ALLOWED');

    const t = await detail(id);
    expect(t.events.map((e) => e.type)).toEqual([
      'CREATED',
      'ASSIGNEE',
      'STATUS',
      'STATUS',
      'STATUS',
      'REOPEN',
      'STATUS',
    ]);
    expect(t.events[1]).toMatchObject({ fromValue: null, toValue: '박담당' });
    const forAgent = (await notices(as.agent)).items.filter((n) => n.ticketId === id);
    expect(forAgent.map((n) => n.type)).toEqual(['REOPENED', 'ASSIGNED']);
  });

  it('계정·권한 요청은 본인 확인을 기록해야 처리할 수 있다', async () => {
    const id = await create({ categoryId: accountCategory });
    await assign(id);
    expect(code(await move(id, as.agent, { to: 'IN_PROGRESS' }))).toBe('IDENTITY_CHECK_REQUIRED');
    const { version } = await detail(id);
    const verify = { method: 'CALLBACK', version };
    expect((await send('POST', `/tickets/${id}/identity`, as.agent, verify)).statusCode).toBe(204);
    expect((await move(id, as.agent, { to: 'IN_PROGRESS' })).statusCode).toBe(204);
    expect(await detail(id)).toMatchObject({
      identityMethod: 'CALLBACK',
      identityVerifiedByName: '박담당',
    });
    const audits = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'IDENTITY_VERIFY'), eq(auditLogs.entityId, String(id))));
    expect(audits).toHaveLength(1);
  });

  it('대장에 연결하지 않은 요청자와 번호가 없는 직원의 전화 확인은 기록할 수 없다', async () => {
    const id = await create({
      categoryId: accountCategory,
      employeeId: undefined,
      requesterName: '방문자',
    });
    const verify = async (method: string) => {
      const { version } = await detail(id);
      return send('POST', `/tickets/${id}/identity`, as.agent, { method, version });
    };
    expect(code(await verify('IN_PERSON'))).toBe('IDENTITY_NEEDS_EMPLOYEE');
    const noPhone = await createEmployee(app.db);
    const body = { employeeId: noPhone.id, version: (await detail(id)).version };
    expect((await send('POST', `/tickets/${id}/requester`, as.agent, body)).statusCode).toBe(204);
    expect(code(await verify('CALLBACK'))).toBe('IDENTITY_NEEDS_EMPLOYEE');
    expect((await verify('IN_PERSON')).statusCode).toBe(204);
  });

  it('다시 연 계정 요청과 퇴사한 직원의 계정 요청은 본인 확인을 다시 받는다', async () => {
    const person = await createEmployee(app.db, { name: '확인', phone: '내선 9' });
    const admin = await createUser(app.db, { role: 'ADMIN' });
    const verified = async () => {
      const id = await create({ categoryId: accountCategory, employeeId: person.id });
      await assign(id);
      await verify(id);
      expect((await move(id, as.agent, { to: 'IN_PROGRESS' })).statusCode).toBe(204);
      return id;
    };
    const verify = async (id: number) =>
      send('POST', `/tickets/${id}/identity`, as.agent, {
        method: 'CALLBACK',
        version: (await detail(id)).version,
      });
    const finish = (id: number) => move(id, as.agent, { to: 'RESOLVED', resolution: '초기화' });

    const reopened = await verified();
    expect((await finish(reopened)).statusCode).toBe(204);
    await move(reopened, as.lead, { to: 'IN_PROGRESS', reason: '다른 권한도 필요하다고 함' });
    expect(await detail(reopened)).toMatchObject({
      identityMethod: null,
      identityVerifiedAt: null,
      identityVerifiedByName: null,
    });
    expect(code(await finish(reopened))).toBe('IDENTITY_CHECK_REQUIRED');
    expect((await verify(reopened)).statusCode).toBe(204);
    expect((await finish(reopened)).statusCode).toBe(204);

    const open = await verified();
    const before = (await detail(open)).version;
    const { name, employeeNo, phone, version } = person;
    const left = await send(
      'PATCH',
      `/employees/${person.id}`,
      await sessionHeaders(app.db, admin.id),
      { name, employeeNo, phone, departmentId: null, locationId: null, isActive: false, version },
    );
    await app.db.update(users).set({ isActive: false }).where(eq(users.id, admin.id));
    expect(left.statusCode, left.body).toBe(204);
    expect(await detail(open)).toMatchObject({ identityMethod: null, version: before + 1 });
    expect(code(await finish(open))).toBe('IDENTITY_CHECK_REQUIRED');
    expect(code(await verify(open))).toBe('IDENTITY_NEEDS_EMPLOYEE');
  });

  it('처리 중에 계정 업무로 바꿔도 본인 확인 없이는 해결할 수 없다', async () => {
    const id = await create();
    await assign(id);
    await move(id, as.agent, { to: 'IN_PROGRESS' });
    const { version } = await detail(id);
    await send('PATCH', `/tickets/${id}`, as.agent, { categoryId: accountCategory, version });
    expect(code(await move(id, as.agent, { to: 'RESOLVED', resolution: '초기화' }))).toBe(
      'IDENTITY_CHECK_REQUIRED',
    );
  });

  it('허용되지 않은 전이와 권한 없는 전이를 거부한다', async () => {
    const id = await create();
    expect(code(await move(id, as.agent, { to: 'RESOLVED', resolution: 'x' }))).toBe(
      'TRANSITION_NOT_ALLOWED',
    );
    await assign(id);
    await move(id, as.agent, { to: 'IN_PROGRESS' });
    expect(code(await move(id, as.agent, { to: 'ON_HOLD', reason: ' ' }))).toBe('REASON_REQUIRED');
    expect(code(await move(id, as.agent, { to: 'RESOLVED' }))).toBe('RESOLUTION_REQUIRED');
    expect(code(await move(id, as.agent, { to: 'CANCELED' }))).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('두 담당자가 동시에 배정하면 한 명만 성공하고 나머지는 409', async () => {
    const id = await create();
    const body = { assigneeId: agentUser.id, version: 1 };
    const results = await Promise.all(
      [as.agent, as.agent2].map((h) => send('POST', `/tickets/${id}/assignee`, h, body)),
    );
    expect(results.map((r) => r.statusCode).toSorted()).toEqual([204, 409]);
  });

  it('담당자 목록에 지금 맡은 미완료 건수가 나온다', async () => {
    const openCount = async () => {
      const agents = (await send('GET', '/agents', as.lead)).json() as Record<string, number>[];
      return agents.find((a) => a.id === agentUser.id)?.openCount ?? NaN;
    };
    const before = await openCount();
    await assign(await create());
    expect(await openCount()).toBe(before + 1);
    await resolve(await create()); // 해결한 건은 세지 않는다.
    expect(await openCount()).toBe(before + 1);
  });

  it('비활성 계정에는 배정할 수 없다', async () => {
    const id = await create();
    const left = await createUser(app.db, { isActive: false });
    const body = { assigneeId: left.id, version: 1 };
    expect(code(await send('POST', `/tickets/${id}/assignee`, as.lead, body))).toBe(
      'INVALID_ASSIGNEE',
    );
  });

  it('우선순위를 바꾸면 등록 시각 기준으로 목표를 다시 계산한다', async () => {
    const id = await create();
    const body = { priority: 'P1', version: 1 };
    expect((await send('PATCH', `/tickets/${id}`, as.agent, body)).statusCode).toBe(204);
    const t = await detail(id);
    expect((t.dueAt as Date).getTime() - t.createdAt.getTime()).toBe(4 * 3_600_000);
    expect(code(await send('PATCH', `/tickets/${id}`, as.agent, body))).toBe('VERSION_CONFLICT');
  });

  it('7일 동안 확인하지 않은 해결 건만 시스템이 종결한다', async () => {
    const [old, fresh] = [await create(), await create()];
    await resolve(old);
    await resolve(fresh);
    await app.db
      .update(tickets)
      .set({ resolvedAt: new Date(Date.now() - 8 * 24 * 3_600_000) })
      .where(eq(tickets.id, old));
    await autoCloseTickets(app.db);
    expect(await detail(old)).toMatchObject({ status: 'CLOSED' });
    expect((await detail(old)).events.at(-1)).toMatchObject({ actorName: null, toValue: 'CLOSED' });
    expect((await detail(fresh)).status).toBe('RESOLVED');
  });
});

describe('작업 시간·자산 연결', () => {
  const log = (minutes: number, endOffset = 0) => {
    const end = Date.now() - 60_000 + endOffset;
    return {
      startedAt: new Date(end - minutes * 60_000).toISOString(),
      endedAt: new Date(end).toISOString(),
      activity: '부품 교체',
    };
  };

  it('분으로 합산되고, 잘못된 기간·미배정은 거부한다', async () => {
    const id = await create();
    const url = `/tickets/${id}/work-logs`;
    expect(code(await send('POST', url, as.agent, log(30)))).toBe('WORK_LOG_NOT_ASSIGNED');
    await assign(id);
    expect(code(await send('POST', url, as.agent, log(-5)))).toBe('WORK_LOG_PERIOD');
    expect(code(await send('POST', url, as.agent, log(30, 3_600_000)))).toBe('WORK_LOG_PERIOD');
    expect(code(await send('POST', url, as.agent, log(25 * 60)))).toBe('WORK_LOG_PERIOD');
    expect((await send('POST', url, as.agent, log(45))).statusCode).toBe(201);
    expect((await detail(id)).workLogs).toMatchObject([{ minutes: 45, agentName: '박담당' }]);
  });

  it('본인 기록만 지울 수 있고 감사 로그가 남는다', async () => {
    const id = await create();
    await assign(id);
    const { id: logId } = (
      await send('POST', `/tickets/${id}/work-logs`, as.agent, log(10))
    ).json();
    expect((await send('DELETE', `/work-logs/${logId}`, as.agent2)).statusCode).toBe(404);
    expect((await send('DELETE', `/work-logs/${logId}`, as.agent)).statusCode).toBe(204);
    const audits = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'WORK_LOG_DELETE'), eq(auditLogs.entityId, String(id))));
    expect(audits).toHaveLength(1);
  });

  it('자산을 연결·해제하면 이력이 한 번씩만 남는다', async () => {
    const id = await create();
    const url = `/tickets/${id}/assets/${othersPc}`;
    await send('PUT', url, as.agent);
    await send('PUT', url, as.agent);
    expect((await detail(id)).assets.map((a) => a.id)).toEqual([othersPc]);
    await send('DELETE', url, as.agent);
    const events = await app.db.select().from(ticketEvents).where(eq(ticketEvents.ticketId, id));
    expect(events.map((e) => e.type)).toEqual(['CREATED', 'ASSET_LINK', 'ASSET_UNLINK']);
  });

  it('대신 등록할 때 그 직원의 장비와 같은 위치의 프린터를 제시한다', async () => {
    const list = (await send('GET', `/people/${employee.id}/devices`, as.agent)).json();
    expect(list.map((a: { id: number; shared: boolean }) => [a.id, a.shared])).toEqual([
      [myPc, false],
      [printer, true],
    ]);
    const people = await send('GET', `/people?q=${encodeURIComponent(`부서-${key}`)}`, as.agent);
    expect(people.json()).toMatchObject([{ id: employee.id, name: '김직원' }]);
  });
});

describe('첨부', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000', 'hex');
  const upload = (url: string, headers: Headers, name: string, content: Buffer) => {
    const boundary = 'itoc-boundary';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return send(
      'POST',
      url,
      { ...headers, 'content-type': `multipart/form-data; boundary=${boundary}` },
      payload,
    );
  };

  it('올린 그대로 내려받고, 항상 다운로드로만 제공한다', async () => {
    const id = await create();
    const res = await upload(`/tickets/${id}/attachments`, as.agent, '화면 캡처.png', PNG);
    expect(res.statusCode, res.body).toBe(204);
    const [file] = (await detail(id)).attachments;
    expect(file).toMatchObject({ originalName: '화면 캡처.png', sizeBytes: PNG.length });
    const down = await send('GET', `/attachments/${file?.id}`, as.agent);
    expect(down.rawPayload.equals(PNG)).toBe(true);
    expect(down.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''%ED/);
    expect(down.headers['x-content-type-options']).toBe('nosniff');
  });

  it('허용되지 않은 종류, 내용이 다른 파일, 20MB 초과를 거부하고 파일을 남기지 않는다', async () => {
    const id = await create();
    const url = `/tickets/${id}/attachments`;
    const stored = () => readdirSync(attachmentDir, { recursive: true }).length;
    const before = stored();
    const svg = Buffer.from('<svg onload="alert(1)"/>');
    expect(code(await upload(url, as.agent, 'a.svg', svg))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(code(await upload(url, as.agent, 'a.png', svg))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(code(await upload(url, as.agent, 'constructor', PNG))).toBe('FILE_TYPE_NOT_ALLOWED');
    const big = Buffer.concat([PNG, Buffer.alloc(20 * 1024 * 1024)]);
    expect(code(await upload(url, as.agent, 'a.png', big))).toBe('FILE_TOO_LARGE');
    expect(stored()).toBe(before);
  });

  it('잘리거나 깨진 본문은 서버 오류가 아니라 400으로 거부하고 파일을 남기지 않는다', async () => {
    const id = await create();
    const before = readdirSync(attachmentDir, { recursive: true }).length;
    const part = (disposition: string, type: string) =>
      `--x\r\nContent-Disposition: form-data; ${disposition}\r\nContent-Type: ${type}\r\n\r\n`;
    const text = part('name="file"; filename="a.txt"', 'text/plain');
    const bodies = {
      '끝이 없음': `${text}내용`,
      '마지막 경계가 깨짐': `${text}내용\r\n--y--\r\n`,
      '머리글에서 끊김': '--x\r\nContent-Disposition: form-data; name="file"; filename="a.txt"',
      '파일 이름이 없음': `${part('name="file"', 'application/octet-stream')}내용\r\n--x--\r\n`,
      '파일이 없음': `${part('name="memo"', 'text/plain')}내용\r\n--x--\r\n`,
      '빈 본문': '',
      '경계만 있음': '--x--\r\n',
    };
    const headers = { ...as.agent, 'content-type': 'multipart/form-data; boundary=x' };
    for (const [name, body] of Object.entries(bodies)) {
      const res = await send('POST', `/tickets/${id}/attachments`, headers, Buffer.from(body));
      expect([res.statusCode, name]).toEqual([400, name]);
    }
    const noBoundary = { ...as.agent, 'content-type': 'multipart/form-data' };
    const res = await send('POST', `/tickets/${id}/attachments`, noBoundary, Buffer.from(text));
    expect(res.statusCode).toBe(400);
    expect(readdirSync(attachmentDir, { recursive: true }).length).toBe(before);
  });

  it('한 건에 10개까지, 이름 속 경로는 버린다', async () => {
    const id = await create();
    const url = `/tickets/${id}/attachments`;
    for (let i = 0; i < 10; i += 1) await upload(url, as.agent, `../../etc/${i}.png`, PNG);
    expect(code(await upload(url, as.agent, 'x.png', PNG))).toBe('TOO_MANY_FILES');
    expect((await detail(id)).attachments.map((a) => a.originalName)).toContain('0.png');
  });

  it('저장한 파일은 서비스 계정과 그 그룹만 읽는다', async () => {
    const id = await create();
    await upload(`/tickets/${id}/attachments`, as.agent, 'a.png', PNG);
    const [file] = await app.db.select().from(attachments).where(eq(attachments.ticketId, id));
    const folder = join(attachmentDir, file?.storageKey.slice(0, 2) ?? '');
    const mode = (path: string) => (statSync(path).mode & 0o777).toString(8);
    expect([mode(folder), mode(join(folder, file?.storageKey ?? ''))]).toEqual(['750', '640']);
  });

  it('디스크 여유가 모자라면 받지 않고 파일도 남기지 않는다', async () => {
    const full = buildTestApp({ minFreeBytes: Number.MAX_SAFE_INTEGER });
    const id = await create();
    const before = readdirSync(attachmentDir, { recursive: true }).length;
    const payload = Buffer.concat([
      Buffer.from('--x\r\nContent-Disposition: form-data; name="file"; filename="a.png"\r\n\r\n'),
      PNG,
      Buffer.from('\r\n--x--\r\n'),
    ]);
    const res = await full.inject({
      method: 'POST',
      url: `/api/tickets/${id}/attachments`,
      headers: { ...as.agent, 'content-type': 'multipart/form-data; boundary=x' },
      payload,
    });
    await full.close();
    expect(code(res)).toBe('STORAGE_FULL');
    expect(readdirSync(attachmentDir, { recursive: true }).length).toBe(before);
  });

  it('볼 수 없는 민감 요청의 첨부는 올리지도 받지도 못한다', async () => {
    const id = await create({ isSensitive: true });
    const url = `/tickets/${id}/attachments`;
    expect((await upload(url, as.agent, 'a.png', PNG)).statusCode).toBe(404);
    await upload(url, as.lead, 'a.png', PNG);
    const [file] = (await detail(id, as.lead)).attachments;
    expect((await send('GET', `/attachments/${file?.id}`, as.agent)).statusCode).toBe(404);
    expect((await send('GET', `/attachments/${file?.id}`, as.lead)).statusCode).toBe(200);
  });
});

describe('알림·유사 요청', () => {
  it('본인 알림만 읽음 처리된다', async () => {
    const id = await create();
    await assign(id);
    const before = await notices(as.agent);
    expect(before.unread).toBeGreaterThan(0);
    const upTo = before.items[0]?.id;
    await send('POST', '/notifications/read', as.agent2, { upTo });
    expect((await notices(as.agent)).unread).toBe(before.unread);
    await send('POST', '/notifications/read', as.agent, { upTo });
    expect((await notices(as.agent)).unread).toBe(0);
  });

  it('해결된 비슷한 요청을 제안한다', async () => {
    const title = `회의실 빔프로젝터 ${key}`;
    const solved = await create({ title });
    await resolve(solved);
    const id = await create({ title: `${title} 고장` });
    const res = await send('GET', `/tickets/${id}/similar`, as.agent);
    expect(res.json().map((t: { id: number }) => t.id)).toContain(solved);
  });
});
