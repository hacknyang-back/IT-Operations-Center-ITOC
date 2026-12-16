import { readdirSync } from 'node:fs';
import { notificationList, type TicketDetail, ticketDetail } from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assets,
  auditLogs,
  categories,
  departments,
  ipAddresses,
  locations,
  subnets,
  ticketEvents,
  tickets,
  users,
} from '../src/db/schema.ts';
import { autoCloseTickets } from '../src/modules/tickets/service.ts';
import { attachmentDir, buildTestApp, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
type Headers = Record<string, string>;
let employee: typeof users.$inferSelect;
let agentUser: typeof users.$inferSelect;
let as: Record<'employee' | 'other' | 'agent' | 'agent2' | 'lead', Headers>;
let pcCategory: number;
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
  employee = await createUser(db, { name: '김직원', ...place });
  const other = await createUser(db);
  agentUser = await createUser(db, { name: '박담당', role: 'AGENT' });
  const agent2 = await createUser(db, { role: 'AGENT' });
  const lead = await createUser(db, { role: 'LEAD' });
  as = {
    employee: await sessionHeaders(db, employee.id),
    other: await sessionHeaders(db, other.id),
    agent: await sessionHeaders(db, agentUser.id),
    agent2: await sessionHeaders(db, agent2.id),
    lead: await sessionHeaders(db, lead.id),
  };
  const idOf = async (code: string) => {
    const [row] = await db.select().from(categories).where(eq(categories.code, code));
    if (!row) throw new Error(code);
    return row.id;
  };
  pcCategory = await idOf('PC');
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
  myPc = await asset('PC1', { currentUserId: employee.id });
  othersPc = await asset('PC2', { currentUserId: other.id });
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
  ...values,
});
async function create(values: object = {}, headers = as.employee): Promise<number> {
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
      Array.from({ length: 20 }, () => send('POST', '/tickets', as.employee, request())),
    );
    expect(new Set(results.map((r) => r.json().ticketNo)).size).toBe(20);
  });

  it('빈 제목, 없는 분류, 남의 장비, 남의 이름으로 등록하는 것은 거부한다', async () => {
    const post = (values: object) => send('POST', '/tickets', as.employee, request(values));
    expect(code(await post({ title: '   ' }))).toBe('VALIDATION_ERROR');
    expect(code(await post({ categoryId: inspection }))).toBe('INVALID_REFERENCE');
    expect(code(await post({ assetIds: [othersPc] }))).toBe('INVALID_REFERENCE');
    expect((await post({ requesterId: agentUser.id })).statusCode).toBe(403);
  });

  it('IT팀은 직원 대신 등록할 수 있고 요청자는 그 직원이다', async () => {
    const id = await create({ requesterId: employee.id, assetIds: [myPc] }, as.agent);
    expect(await detail(id, as.employee)).toMatchObject({
      requesterName: '김직원',
      createdByName: '박담당',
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
    expect((await send('POST', '/tickets/internal', as.employee, body)).statusCode).toBe(403);
    const res = await send('POST', '/tickets/internal', as.lead, body);
    expect(res.statusCode, res.body).toBe(201);
    const t = await detail(res.json().id);
    expect(t).toMatchObject({ kind: 'INTERNAL', status: 'ASSIGNED', requesterName: null });
    expect(t.dueAt?.toISOString()).toBe('2030-01-15T14:59:59.000Z');
  });
});

describe('조회 범위', () => {
  it('직원은 남의 요청을 목록·상세·첨부·변경 어디서도 볼 수 없다(404)', async () => {
    const id = await create();
    const list = await send('GET', '/tickets?pageSize=200', as.other);
    expect(list.json()).toEqual({ items: [], total: 0 });
    expect((await send('GET', `/tickets/${id}`, as.other)).statusCode).toBe(404);
    expect(
      (await send('POST', `/tickets/${id}/comments`, as.other, { body: 'x' })).statusCode,
    ).toBe(404);
    const cancel = await send('POST', `/tickets/${id}/transitions`, as.other, {
      to: 'CANCELED',
      version: 1,
    });
    expect(cancel.statusCode).toBe(404);
  });

  it('민감 요청은 배정된 담당자와 팀장만 본다', async () => {
    const id = await create({ isSensitive: true });
    expect((await send('GET', `/tickets/${id}`, as.agent)).statusCode).toBe(404);
    await assign(id);
    expect((await detail(id, as.agent)).isSensitive).toBe(true);
    expect((await send('GET', `/tickets/${id}`, as.agent2)).statusCode).toBe(404);
    const list = await send('GET', `/tickets?requester=${employee.id}&pageSize=200`, as.agent2);
    expect(list.json().items.map((t: { id: number }) => t.id)).not.toContain(id);
  });

  it('내부 메모·작업 기록·IP는 요청자에게 보내지 않는다', async () => {
    const id = await create({ assetIds: [myPc] });
    await assign(id);
    await send('POST', `/tickets/${id}/comments`, as.agent, { body: '내부', isInternal: true });
    await send('POST', `/tickets/${id}/comments`, as.agent, { body: '공개' });
    const mine = await detail(id, as.employee);
    expect(mine.comments.map((c) => c.body)).toEqual(['공개']);
    expect(mine.assets[0]?.staff).toBeUndefined();
    const theirs = await detail(id);
    expect(theirs.comments).toHaveLength(2);
    expect(theirs.assets[0]?.staff?.ips[0]).toMatchObject({
      address: '10.251.0.10',
      subnetCidr: '10.251.0.0/24',
    });
    const denied = await send('POST', `/tickets/${id}/comments`, as.employee, {
      body: 'x',
      isInternal: true,
    });
    expect(denied.statusCode).toBe(403);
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
  it('배정 → 처리 → 해결 → 재오픈 → 해결 → 종결이 이력·알림과 함께 남는다', async () => {
    const id = await create();
    await resolve(id);
    expect(await detail(id)).toMatchObject({
      status: 'RESOLVED',
      resolutionSummary: '전원부 교체',
    });
    expect(code(await move(id, as.employee, { to: 'IN_PROGRESS' }))).toBe('REASON_REQUIRED');
    const reopened = await move(id, as.employee, { to: 'IN_PROGRESS', reason: '또 꺼져요' });
    expect(reopened.statusCode).toBe(204);
    expect(await detail(id)).toMatchObject({ reopenCount: 1, resolvedAt: null });
    await move(id, as.agent, { to: 'RESOLVED', resolution: '메인보드 교체' });
    expect((await move(id, as.employee, { to: 'CLOSED' })).statusCode).toBe(204);

    const t = await detail(id);
    expect(t.status).toBe('CLOSED');
    expect(t.transitions).toEqual([]);
    expect(t.events.map((e) => e.type)).toEqual([
      'CREATED',
      'ASSIGNEE',
      'STATUS',
      'STATUS',
      'STATUS',
      'REOPEN',
      'STATUS',
      'STATUS',
    ]);
    expect(t.events[1]).toMatchObject({ fromValue: null, toValue: '박담당' });
    const forAgent = (await notices(as.agent)).items.filter((n) => n.ticketId === id);
    expect(forAgent.map((n) => n.type)).toEqual(['STATUS', 'REOPENED', 'ASSIGNED']);

    const late = await send('POST', `/tickets/${id}/comments`, as.employee, { body: '추가' });
    expect(code(late)).toBe('TICKET_CLOSED');
  });

  it('허용되지 않은 전이와 권한 없는 전이를 거부한다', async () => {
    const id = await create();
    expect(code(await move(id, as.agent, { to: 'RESOLVED', resolution: 'x' }))).toBe(
      'TRANSITION_NOT_ALLOWED',
    );
    await assign(id);
    expect(code(await move(id, as.employee, { to: 'IN_PROGRESS' }))).toBe('TRANSITION_NOT_ALLOWED');
    await move(id, as.agent, { to: 'IN_PROGRESS' });
    expect(code(await move(id, as.agent, { to: 'ON_HOLD', reason: ' ' }))).toBe('REASON_REQUIRED');
    expect(code(await move(id, as.agent, { to: 'RESOLVED' }))).toBe('RESOLUTION_REQUIRED');
    expect(code(await move(id, as.employee, { to: 'CANCELED' }))).toBe('TRANSITION_NOT_ALLOWED');
  });

  it('버튼 목록은 사용자별로 할 수 있는 전이만 준다', async () => {
    const id = await create();
    const to = async (headers: Headers) => (await detail(id, headers)).transitions.map((t) => t.to);
    expect(await to(as.employee)).toEqual(['CANCELED']);
    expect(await to(as.agent)).toEqual(['ASSIGNED', 'CANCELED']);
  });

  it('두 담당자가 동시에 배정하면 한 명만 성공하고 나머지는 409', async () => {
    const id = await create();
    const body = { assigneeId: agentUser.id, version: 1 };
    const results = await Promise.all(
      [as.agent, as.agent2].map((h) => send('POST', `/tickets/${id}/assignee`, h, body)),
    );
    expect(results.map((r) => r.statusCode).toSorted()).toEqual([204, 409]);
  });

  it('직원에게는 배정할 수 없고 직원이 배정할 수도 없다', async () => {
    const id = await create();
    const body = { assigneeId: employee.id, version: 1 };
    expect(code(await send('POST', `/tickets/${id}/assignee`, as.lead, body))).toBe(
      'INVALID_ASSIGNEE',
    );
    expect((await send('POST', `/tickets/${id}/assignee`, as.employee, body)).statusCode).toBe(403);
  });

  it('우선순위를 바꾸면 등록 시각 기준으로 목표를 다시 계산한다', async () => {
    const id = await create();
    const body = { priority: 'P1', version: 1 };
    expect((await send('PATCH', `/tickets/${id}`, as.employee, body)).statusCode).toBe(403);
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

  it('분으로 합산되고, 잘못된 기간·미배정·직원은 거부한다', async () => {
    const id = await create();
    const url = `/tickets/${id}/work-logs`;
    expect(code(await send('POST', url, as.agent, log(30)))).toBe('WORK_LOG_NOT_ASSIGNED');
    await assign(id);
    expect((await send('POST', url, as.employee, log(30))).statusCode).toBe(403);
    expect(code(await send('POST', url, as.agent, log(-5)))).toBe('WORK_LOG_PERIOD');
    expect(code(await send('POST', url, as.agent, log(30, 3_600_000)))).toBe('WORK_LOG_PERIOD');
    expect(code(await send('POST', url, as.agent, log(25 * 60)))).toBe('WORK_LOG_PERIOD');
    expect((await send('POST', url, as.agent, log(45))).statusCode).toBe(201);
    expect((await detail(id)).workLogs).toMatchObject([{ minutes: 45, agentName: '박담당' }]);
    expect((await detail(id, as.employee)).workLogs).toEqual([]);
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
    expect((await send('PUT', url, as.employee)).statusCode).toBe(403);
    await send('PUT', url, as.agent);
    await send('PUT', url, as.agent);
    expect((await detail(id)).assets.map((a) => a.id)).toEqual([othersPc]);
    await send('DELETE', url, as.agent);
    const events = await app.db.select().from(ticketEvents).where(eq(ticketEvents.ticketId, id));
    expect(events.map((e) => e.type)).toEqual(['CREATED', 'ASSET_LINK', 'ASSET_UNLINK']);
  });

  it('직원은 본인 장비와 같은 위치의 프린터만 고를 수 있다', async () => {
    const list = (await send('GET', `/my-assets?userId=${agentUser.id}`, as.employee)).json();
    expect(list.map((a: { id: number; shared: boolean }) => [a.id, a.shared])).toEqual([
      [myPc, false],
      [printer, true],
    ]);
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
    const res = await upload(`/tickets/${id}/attachments`, as.employee, '화면 캡처.png', PNG);
    expect(res.statusCode, res.body).toBe(204);
    const [file] = (await detail(id, as.employee)).attachments;
    expect(file).toMatchObject({ originalName: '화면 캡처.png', sizeBytes: PNG.length });
    const down = await send('GET', `/attachments/${file?.id}`, as.agent);
    expect(down.rawPayload.equals(PNG)).toBe(true);
    expect(down.headers['content-disposition']).toMatch(/^attachment; filename\*=UTF-8''%ED/);
    expect(down.headers['x-content-type-options']).toBe('nosniff');
    expect((await send('GET', `/attachments/${file?.id}`, as.other)).statusCode).toBe(404);
  });

  it('허용되지 않은 종류, 내용이 다른 파일, 20MB 초과를 거부하고 파일을 남기지 않는다', async () => {
    const id = await create();
    const url = `/tickets/${id}/attachments`;
    const stored = () => readdirSync(attachmentDir, { recursive: true }).length;
    const before = stored();
    const svg = Buffer.from('<svg onload="alert(1)"/>');
    expect(code(await upload(url, as.employee, 'a.svg', svg))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(code(await upload(url, as.employee, 'a.png', svg))).toBe('FILE_TYPE_NOT_ALLOWED');
    expect(code(await upload(url, as.employee, 'constructor', PNG))).toBe('FILE_TYPE_NOT_ALLOWED');
    const big = Buffer.concat([PNG, Buffer.alloc(20 * 1024 * 1024)]);
    expect(code(await upload(url, as.employee, 'a.png', big))).toBe('FILE_TOO_LARGE');
    expect((await upload(url, as.other, 'a.png', PNG)).statusCode).toBe(404);
    expect(stored()).toBe(before);
  });

  it('한 건에 10개까지, 이름 속 경로는 버린다', async () => {
    const id = await create();
    const url = `/tickets/${id}/attachments`;
    for (let i = 0; i < 10; i += 1) await upload(url, as.employee, `../../etc/${i}.png`, PNG);
    expect(code(await upload(url, as.employee, 'x.png', PNG))).toBe('TOO_MANY_FILES');
    expect((await detail(id)).attachments.map((a) => a.originalName)).toContain('0.png');
  });

  it('작업 증빙은 요청자에게 이름도 보이지 않는다', async () => {
    const id = await create();
    await assign(id);
    const end = Date.now() - 60_000;
    const { id: logId } = (
      await send('POST', `/tickets/${id}/work-logs`, as.agent, {
        startedAt: new Date(end - 600_000),
        endedAt: new Date(end),
        activity: '점검',
      })
    ).json();
    const url = `/tickets/${id}/attachments?workLogId=${logId}`;
    expect((await upload(url, as.employee, 'a.png', PNG)).statusCode).toBe(404);
    expect((await upload(url, as.agent, 'proof.png', PNG)).statusCode).toBe(204);
    const [proof] = (await detail(id)).attachments;
    expect(proof?.workLogId).toBe(logId);
    const mine = await detail(id, as.employee);
    expect(JSON.stringify(mine)).not.toContain('proof.png');
    expect((await send('GET', `/attachments/${proof?.id}`, as.employee)).statusCode).toBe(404);
  });
});

describe('알림·유사 요청', () => {
  it('본인 알림만 읽음 처리된다', async () => {
    const id = await create();
    await assign(id);
    await send('POST', `/tickets/${id}/comments`, as.agent, { body: '확인 중입니다' });
    const before = await notices(as.agent);
    expect((await notices(as.employee)).unread).toBeGreaterThan(0);
    await send('POST', '/notifications/read', as.employee);
    expect((await notices(as.employee)).unread).toBe(0);
    expect((await notices(as.agent)).unread).toBe(before.unread);
  });

  it('해결된 비슷한 요청을 제안한다', async () => {
    const title = `회의실 빔프로젝터 ${key}`;
    const solved = await create({ title });
    await resolve(solved);
    const id = await create({ title: `${title} 고장` });
    const res = await send('GET', `/tickets/${id}/similar`, as.agent);
    expect(res.json().map((t: { id: number }) => t.id)).toContain(solved);
    expect((await send('GET', `/tickets/${id}/similar`, as.employee)).statusCode).toBe(403);
  });
});
