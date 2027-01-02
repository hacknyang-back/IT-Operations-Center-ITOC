import type { AddressInfo } from 'node:net';
import { eq } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { categories, requesterSessionTickets, users } from '../src/db/schema.ts';
import { rememberTicket } from '../src/modules/intake/access.ts';
import { insertRequest } from '../src/modules/tickets/service.ts';
import { buildTestApp, createUser, sessionHeaders, sessionSecret } from './helpers.ts';

/** 끝나지 않는 응답이라 inject로는 볼 수 없다. 실제로 연결해 받은 글을 모은다. */
const app = buildTestApp({ cookieSecure: false });
let base: string;
let category: number;

app.register(async (scope) => {
  scope.get('/remember/:id', { config: { access: 'public' } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    await app.db.transaction((tx) =>
      rememberTicket(tx, req, reply, { sessionSecret, cookieSecure: false }, Number(id), false),
    );
    return {};
  });
});

beforeAll(async () => {
  await app.listen({ host: '127.0.0.1', port: 0 });
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
  const [row] = await app.db.select().from(categories).where(eq(categories.code, 'PC'));
  category = row?.id ?? 0;
});
const opened: AbortController[] = [];
afterEach(() => {
  for (const c of opened.splice(0)) c.abort();
});
afterAll(() => app.close());

type Headers = Record<string, string>;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function listen(url: string, headers: Headers) {
  const controller = new AbortController();
  opened.push(controller);
  const res = await fetch(`${base}/api${url}`, { headers, signal: controller.signal });
  const stream = {
    status: res.status,
    type: res.headers.get('content-type'),
    text: '',
    done: false,
  };
  if (res.status === 200 && res.body) {
    const decoder = new TextDecoder();
    void (async () => {
      for await (const chunk of res.body ?? []) stream.text += decoder.decode(chunk);
      stream.done = true;
    })().catch(() => (stream.done = true));
  }
  return stream;
}
type Stream = Awaited<ReturnType<typeof listen>>;
const changes = (s: Stream) => s.text.split('event: change').length - 1;
async function until(check: () => boolean, message: string) {
  for (let i = 0; i < 60; i += 1) {
    if (check()) return;
    await sleep(50);
  }
  throw new Error(message);
}
/** 오지 않아야 하는 신호는 모으는 시간보다 넉넉히 기다려 본다. */
const quiet = () => sleep(600);

const post = (path: string, headers: Headers, body: object) =>
  fetch(`${base}/api${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
const newTicket = () =>
  app.db.transaction((tx) =>
    insertRequest(tx, 'REQUESTER', {
      title: '실시간 시험',
      description: '',
      categoryId: category,
      isSensitive: false,
      contactPhone: null,
      locationText: null,
      assetIds: [],
      requester: { name: '김직원' },
      channel: 'PORTAL',
      accessCode: 'x',
    }),
  );
async function browserFor(id: number): Promise<Headers> {
  const res = await fetch(`${base}/remember/${id}`);
  const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]);
  return { cookie: cookie.join('; '), 'x-itoc-client': 'web' };
}

describe('IT팀 화면', () => {
  it('요청이 바뀌면 "바뀌었다"만 오고 내용은 오지 않는다', async () => {
    const user = await createUser(app.db);
    const headers = await sessionHeaders(app.db, user.id);
    const s = await listen('/events', headers);
    expect([s.status, s.type]).toEqual([200, 'text/event-stream; charset=utf-8']);
    await until(() => s.text.includes('event: ready'), '연결되지 않았습니다.');
    await quiet();
    const before = changes(s);
    const t = await newTicket();
    await until(() => changes(s) > before, '바뀐 것이 오지 않았습니다.');
    expect(s.text).not.toMatch(/실시간 시험|김직원/);
    expect(s.text).not.toContain(t.ticketNo);
    expect(s.text.replaceAll(/event: (ready|change)\ndata: \{\}\n\n/g, '')).toBe('');
  });

  it('로그인하지 않으면 열 수 없다', async () => {
    expect((await listen('/events', {})).status).toBe(401);
  });

  it.each([
    ['로그아웃', async (h: Headers) => void (await post('/auth/logout', h, {}))],
    [
      '역할 변경',
      async (_: Headers, id: number) =>
        void (await app.db.update(users).set({ role: 'LEAD' }).where(eq(users.id, id))),
    ],
    [
      '사용 중지',
      async (_: Headers, id: number) =>
        void (await app.db.update(users).set({ isActive: false }).where(eq(users.id, id))),
    ],
    [
      '비밀번호 초기화',
      async (_: Headers, id: number) =>
        void (await app.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, id))),
    ],
  ])('%s: 바로 끊긴다', async (_, act) => {
    const user = await createUser(app.db);
    const [headers, bystander] = [
      await sessionHeaders(app.db, user.id),
      await sessionHeaders(app.db, (await createUser(app.db)).id),
    ];
    const s = await listen('/events', headers);
    const other = await listen('/events', bystander);
    await act(headers, user.id);
    await until(() => s.done, '끊기지 않았습니다.');
    expect(other.done).toBe(false);
  });

  it('한 로그인이 여는 수에 한도가 있고, 닫으면 다시 열 수 있다', async () => {
    const headers = await sessionHeaders(app.db, (await createUser(app.db)).id);
    for (let i = 0; i < 6; i += 1) expect((await listen('/events', headers)).status).toBe(200);
    // 서버가 바쁜 것(503)이 아니라 이 로그인이 너무 많이 연 것이다.
    expect((await listen('/events', headers)).status).toBe(429);
    opened.shift()?.abort();
    for (let i = 0; ; i += 1) {
      const { status } = await listen('/events', headers);
      if (status === 200) break;
      if (i > 20) throw new Error('닫은 자리가 비지 않았습니다.');
      await sleep(50);
    }
  });

  it('IT팀 자리 100개가 다 차면 처음 여는 사람에게도 503으로 답한다', async () => {
    const { id } = await createUser(app.db);
    for (let i = 0; i < 100; i += 5) {
      const headers = await sessionHeaders(app.db, id);
      const five = await Promise.all(Array.from({ length: 5 }, () => listen('/events', headers)));
      expect(five.map((s) => s.status)).toEqual([200, 200, 200, 200, 200]);
    }
    expect((await listen('/events', await sessionHeaders(app.db, id))).status).toBe(503);
  });
});

describe('직원 화면', () => {
  it('공개된 변경만 오고, 내부 메모와 동료에게 묻기는 신호도 가지 않는다', async () => {
    const lead = await createUser(app.db, { role: 'LEAD' });
    const colleague = await createUser(app.db);
    const staff = await sessionHeaders(app.db, lead.id);
    const [mine, theirs] = [await newTicket(), await newTicket()];
    const s = await listen('/intake/events', await browserFor(mine.id));
    expect(s.status).toBe(200);
    await post(`/tickets/${mine.id}/assignee`, staff, { assigneeId: lead.id, version: 1 });
    await until(() => changes(s) === 1, '배정이 오지 않았습니다.');

    const silent = [
      await post(`/tickets/${mine.id}/comments`, staff, { body: '메모', isInternal: true }),
      await post(`/tickets/${mine.id}/feedback`, staff, { askedTo: colleague.id, question: '?' }),
      await post(`/tickets/${theirs.id}/comments`, staff, { body: '남의 요청' }),
    ];
    expect(silent.map((r) => r.status)).toEqual([204, 204, 204]);
    await quiet();
    expect(changes(s)).toBe(1);

    await post(`/tickets/${mine.id}/comments`, staff, { body: '답변' });
    await until(() => changes(s) === 2, '답변이 오지 않았습니다.');
    expect(s.text).not.toContain('답변');
  });

  it('연 요청이 없으면 열 수 없고, 연결이 끊긴 요청은 더 알리지 않는다', async () => {
    expect((await listen('/intake/events', { 'x-itoc-client': 'web' })).status).toBe(404);
    const t = await newTicket();
    const s = await listen('/intake/events', await browserFor(t.id));
    expect(s.status).toBe(200);
    // 확인코드를 다시 발급하면 이 브라우저의 연결이 지워진다.
    await app.db.delete(requesterSessionTickets).where(eq(requesterSessionTickets.ticketId, t.id));
    await until(() => s.done, '끊기지 않았습니다.');
  });
});

it('서버를 끝낼 때 열린 연결 때문에 기다리지 않는다', async () => {
  const second = buildTestApp();
  await second.listen({ host: '127.0.0.1', port: 0 });
  const { port } = second.server.address() as AddressInfo;
  const headers = await sessionHeaders(app.db, (await createUser(app.db)).id);
  const res = await fetch(`http://127.0.0.1:${port}/api/events`, { headers });
  expect(res.status).toBe(200);
  const started = Date.now();
  await second.close();
  expect(Date.now() - started).toBeLessThan(3000);
  await res.text();
});

it('LISTEN이 오류 없이 끝나도 기존 응답을 닫고 다시 연결하면 다음 변경을 한 번 받는다', async () => {
  const second = buildTestApp();
  const headers = await sessionHeaders(app.db, (await createUser(app.db)).id);
  await second.listen({ host: '127.0.0.1', port: 0 });
  const saved = base;
  const queries = vi.spyOn(pg.Client.prototype, 'query');
  try {
    base = `http://127.0.0.1:${(second.server.address() as AddressInfo).port}`;
    const stream = await listen('/events', headers);
    expect(stream.status).toBe(200);
    const index = queries.mock.calls.findIndex((args) => String(args[0]) === 'LISTEN itoc_changes');
    const client = queries.mock.contexts[index];
    if (!(client instanceof pg.Client)) throw new Error('LISTEN 연결 없음');
    await client.end();
    await until(() => stream.done, '끊어진 연결을 계속 사용합니다.');
    const again = await listen('/events', headers);
    expect(again.status).toBe(200);
    await newTicket();
    await until(() => changes(again) > 0, '재연결 후 신호가 없습니다.');
    await quiet();
    expect(changes(again)).toBe(1);
  } finally {
    queries.mockRestore();
    base = saved;
    await second.close();
  }
});
