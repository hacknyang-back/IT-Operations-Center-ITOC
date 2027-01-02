// 여러 명이 같은 순간에 누르는 상황. 실제 PostgreSQL에 요청을 동시에 보내, 한 명만 성공하고
// 나머지는 이해할 수 있는 오류를 받는지, 기록이 겹치거나 빠지지 않는지 확인한다.
import { notificationList, requesterTicket } from '@itoc/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  assets,
  assetAssignments,
  auditLogs,
  categories,
  departments,
  ipAddresses,
  notifications,
  requesterSessionTickets,
  subnets,
  ticketComments,
  ticketEvents,
  tickets,
  workLogs,
} from '../src/db/schema.ts';
import { issueFormToken } from '../src/modules/intake/access.ts';
import {
  buildTestApp,
  connectOwner,
  createEmployee,
  createUser,
  sessionHeaders,
  sessionSecret,
} from './helpers.ts';

const app = buildTestApp();
const owner = connectOwner();
const key = Date.now().toString(36);
type Headers = Record<string, string>;
type Response = Awaited<ReturnType<typeof send>>;
const PEOPLE = 10;
let team: { id: number; headers: Headers }[] = [];
let category = 0;

/** n번째 담당자. 모두 관리자라 어느 화면이든 쓸 수 있다. */
const person = (n: number) => {
  const found = team[n % team.length];
  if (!found) throw new Error('담당자가 없습니다.');
  return found;
};

function send(
  method: InjectOptions['method'],
  url: string,
  payload?: InjectOptions['payload'],
  headers = person(0).headers,
) {
  return app.inject({ method, url: `/api${url}`, headers, payload });
}
const together = <T>(n: number, run: (i: number) => Promise<T>) =>
  Promise.all(Array.from({ length: n }, (_, i) => run(i)));
/** 결과를 '201' 또는 '409 IP_TAKEN'으로 줄여 순서 없이 비교한다. */
const outcomes = (all: Response[]) =>
  all
    .map((r) => (r.statusCode < 400 ? `${r.statusCode}` : `${r.statusCode} ${r.json().error.code}`))
    .toSorted();
const onlyOne = (ok: number, n: number, failure: string) =>
  [`${ok}`, ...Array.from({ length: n - 1 }, () => failure)].toSorted();

beforeAll(async () => {
  await app.ready();
  team = await together(PEOPLE, async (i) => {
    const user = await createUser(app.db, { role: 'ADMIN', name: `동시${i}` });
    return { id: user.id, headers: await sessionHeaders(app.db, user.id) };
  });
  const [pc] = await app.db.select().from(categories).where(eq(categories.code, 'PC'));
  category = pc?.id ?? 0;
});
afterAll(async () => {
  await app.close();
  await owner.$client.end();
});

const intake = (name: string, values: object = {}, address = '10.30.0.1') =>
  app.inject({
    method: 'POST',
    url: '/api/intake/tickets',
    remoteAddress: address,
    headers: { 'x-itoc-client': 'web' },
    payload: {
      formToken: issueFormToken(sessionSecret, Date.now() - 10_000),
      retryKey: 'concurrency-test-retry-key',
      title: '모니터가 안 켜져요',
      description: '전원 불은 들어와요',
      categoryId: category,
      name,
      departmentName: '총무팀',
      locationText: '3층',
      contactPhone: '1234',
      remember: false,
      ...values,
    },
  });

async function newTicket(values: Partial<typeof tickets.$inferInsert> = {}) {
  const res = await send('POST', '/tickets/internal', {
    title: '동시 작업',
    description: '시험',
    categoryId: (await app.db.select().from(categories).where(eq(categories.code, 'INSPECTION')))[0]
      ?.id,
    priority: 'P3',
  });
  expect(res.statusCode, res.body).toBe(201);
  const id = res.json().id as number;
  if (Object.keys(values).length > 0)
    await app.db.update(tickets).set(values).where(eq(tickets.id, id));
  return id;
}
const row = async (id: number) => {
  const [ticket] = await app.db.select().from(tickets).where(eq(tickets.id, id));
  if (!ticket) throw new Error('요청이 없습니다.');
  return ticket;
};
async function newAsset(values: Partial<typeof assets.$inferInsert> = {}) {
  const [asset] = await app.db
    .insert(assets)
    .values({
      assetTag: `CC-${crypto.randomUUID().slice(0, 8)}`,
      type: 'LAPTOP',
      manufacturer: 'LG',
      model: 'gram',
      ...values,
    })
    .returning();
  if (!asset) throw new Error('장비가 없습니다.');
  return asset;
}
async function newSubnet(cidr: string) {
  const [subnet] = await app.db.insert(subnets).values({ cidr, name: '동시' }).returning();
  return subnet?.id ?? 0;
}

describe('접수', () => {
  it('30명이 동시에 접수해도 번호가 겹치거나 건너뛰지 않는다', async () => {
    const all = await together(30, (i) => intake(`동시접수${key}${i}`, {}, `10.31.0.${i + 1}`));
    expect(outcomes(all)).toEqual(Array.from({ length: 30 }, () => '201'));
    const numbers = all
      .map((r) => Number(String(r.json().ticketNo).split('-')[2]))
      .toSorted((a, b) => a - b);
    expect(numbers).toEqual(numbers.map((_, i) => (numbers[0] ?? 0) + i));
  });

  it('같은 접수 화면에서 여러 번 눌러도 한 건이고 모두 같은 번호를 받는다', async () => {
    const formToken = issueFormToken(sessionSecret, Date.now() - 10_000);
    const all = await together(6, () => intake(`연타${key}`, { formToken }));
    expect(outcomes(all)).toEqual(Array.from({ length: 6 }, () => '201'));
    expect(new Set(all.map((r) => r.json().ticketNo)).size).toBe(1);
  });

  it('창 여러 개로 같은 내용을 동시에 보내도 한 건만 접수한다', async () => {
    const all = await together(5, () => intake(`중복${key}`));
    expect(outcomes(all)).toEqual(onlyOne(201, 5, '409 DUPLICATE_REQUEST'));
  });

  it('같은 사람의 접수 횟수 제한은 동시에 보내도 지켜진다', async () => {
    const all = await together(12, (i) => intake(`제한${key}`, { title: `요청 ${i}` }));
    expect(all.filter((r) => r.statusCode === 201)).toHaveLength(5);
    expect(all.filter((r) => r.statusCode === 429)).toHaveLength(7);
  });
});

describe('요청 처리', () => {
  it('여러 담당자가 동시에 맡으면 한 명만 담당자가 되고 이력도 한 번만 남는다', async () => {
    const id = await newTicket();
    const { version } = await row(id);
    const all = await together(PEOPLE, (i) =>
      send(
        'POST',
        `/tickets/${id}/assignee`,
        { assigneeId: person(i).id, version },
        person(i).headers,
      ),
    );
    expect(outcomes(all)).toEqual(onlyOne(204, PEOPLE, '409 VERSION_CONFLICT'));
    const events = await app.db
      .select()
      .from(ticketEvents)
      .where(and(eq(ticketEvents.ticketId, id), eq(ticketEvents.type, 'ASSIGNEE')));
    expect(events.map((e) => e.toValue)).toEqual([String((await row(id)).assigneeId)]);
  });

  it('동시에 단 답글은 하나도 빠지지 않는다', async () => {
    const id = await newTicket();
    const all = await together(20, (i) =>
      send(
        'POST',
        `/tickets/${id}/comments`,
        { body: `답글 ${i}`, isInternal: true },
        person(i).headers,
      ),
    );
    expect(outcomes(all)).toEqual(Array.from({ length: 20 }, () => '204'));
    const saved = await app.db
      .select()
      .from(ticketComments)
      .where(eq(ticketComments.ticketId, id))
      .orderBy(ticketComments.id);
    expect(saved).toHaveLength(20);
    // 저장된 순서와 화면에 보이는 시각의 순서가 같아야 한다.
    const times = saved.map((c) => c.createdAt.getTime());
    expect(times).toEqual(times.toSorted((a, b) => a - b));
  });

  it('같은 작업 기록을 두 번 지우면 한 번만 성공하고 감사 기록도 하나다', async () => {
    const id = await newTicket({ status: 'IN_PROGRESS', assigneeId: person(0).id });
    const startedAt = new Date(Date.now() - 3_600_000);
    const [log] = await app.db
      .insert(workLogs)
      .values({
        ticketId: id,
        agentId: person(0).id,
        startedAt,
        endedAt: new Date(),
        activity: '점검',
      })
      .returning();
    const all = await together(4, () => send('DELETE', `/work-logs/${log?.id}`));
    expect(outcomes(all)).toEqual(onlyOne(204, 4, '404 NOT_FOUND'));
    const audits = await owner
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'WORK_LOG_DELETE'), eq(auditLogs.entityId, String(id))));
    expect(audits).toHaveLength(1);
  });

  it('확인코드를 동시에 재발급하면 한 명만 성공해, 이미 못 쓰는 코드를 안내하지 않는다', async () => {
    const created = await intake(`재발급${key}`);
    const [ticket] = await app.db
      .select()
      .from(tickets)
      .where(eq(tickets.ticketNo, created.json().ticketNo));
    const all = await together(3, (i) =>
      send(
        'POST',
        `/tickets/${ticket?.id}/access-code`,
        { version: ticket?.version },
        person(i).headers,
      ),
    );
    expect(outcomes(all)).toEqual(onlyOne(200, 3, '409 VERSION_CONFLICT'));
    const { accessCode } = (all.find((r) => r.statusCode === 200) ?? all[0])?.json() ?? {};
    const opened = await app.inject({
      method: 'POST',
      url: '/api/intake/access',
      headers: { 'x-itoc-client': 'web' },
      payload: { ticketNo: created.json().ticketNo, accessCode, remember: false },
    });
    expect(opened.statusCode, opened.body).toBe(204);
  });

  it('저장 중이던 답글은, 그 사이 화면을 연 직원에게 새 소식으로 남는다', async () => {
    const created = await intake(`새소식${key}`);
    const { ticketNo } = created.json() as { ticketNo: string };
    const cookie = created.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const [ticket] = await app.db.select().from(tickets).where(eq(tickets.ticketNo, ticketNo));
    const id = ticket?.id ?? 0;
    const view = () => app.inject({ url: `/api/intake/tickets/${ticketNo}`, headers: { cookie } });

    // 다른 작업이 요청을 잠근 동안 답글이 기다리고, 직원은 그 사이에 화면을 연다.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked = () => {};
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const blocker = owner.transaction(async (tx) => {
      await tx.select().from(tickets).where(eq(tickets.id, id)).for('update');
      locked();
      await held;
    });
    await isLocked;
    const reply = send('POST', `/tickets/${id}/comments`, { body: '늦은 답글', isInternal: false });
    await new Promise((resolve) => setTimeout(resolve, 150));
    const seen = view();
    await new Promise((resolve) => setTimeout(resolve, 150));
    release();
    await blocker;
    expect((await reply).statusCode).toBe(204);
    const shown = requesterTicket.parse((await seen).json()).comments.length;
    const mine = await app.inject({ url: '/api/intake/tickets', headers: { cookie } });
    // 화면에 이미 보였거나(1건), 아니면 새 소식 표시가 있어야 한다.
    expect(shown === 1 || mine.json()[0].hasUpdate).toBe(true);
  });

  it('확인코드를 재발급하는 순간 기다리던 옛 브라우저는 읽지도 쓰지도 못한다', async () => {
    const created = await intake(`재발급중${key}`);
    const { ticketNo, accessCode } = created.json() as { ticketNo: string; accessCode: string };
    const cookie = created.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const [ticket] = await app.db.select().from(tickets).where(eq(tickets.ticketNo, ticketNo));
    const id = ticket?.id ?? 0;
    const url = `/api/intake/tickets/${ticketNo}`;
    const headers = { cookie, 'x-itoc-client': 'web' };
    const upload = [
      '--x',
      'content-disposition: form-data; name="file"; filename="a.txt"',
      'content-type: text/plain',
      '',
      '늦은 첨부',
      '--x--',
      '',
    ].join('\r\n');

    let waiting: Promise<Response[]> = Promise.resolve([]);
    await owner.transaction(async (tx) => {
      // 재발급이 하는 일: 요청을 잠그고, 코드를 바꾸고, 기억된 브라우저를 모두 끊는다.
      await tx.select().from(tickets).where(eq(tickets.id, id)).for('update');
      await tx.update(tickets).set({ accessCodeHash: 'x' }).where(eq(tickets.id, id));
      await tx.delete(requesterSessionTickets).where(eq(requesterSessionTickets.ticketId, id));
      waiting = Promise.all([
        app.inject({ url, headers }),
        app.inject({
          method: 'POST',
          url: `${url}/comments`,
          headers,
          payload: { body: '늦은 답글' },
        }),
        app.inject({
          method: 'POST',
          url: `${url}/attachments`,
          headers: { ...headers, 'content-type': 'multipart/form-data; boundary=x' },
          payload: upload,
        }),
        app.inject({
          method: 'POST',
          url: `${url}/transitions`,
          headers,
          payload: { to: 'CANCELED', reason: '늦은 취소', version: ticket?.version },
        }),
        app.inject({
          method: 'POST',
          url: '/api/intake/access',
          headers: { 'x-itoc-client': 'web' },
          payload: { ticketNo, accessCode, remember: false },
        }),
      ]);
      // 다섯 모두 잠금을 기다리게 된 뒤에 재발급을 끝낸다.
      await expect
        .poll(async () => {
          const { rows } = await owner.execute<{ n: number }>(
            sql`SELECT count(DISTINCT pid)::int AS n FROM pg_locks WHERE NOT granted`,
          );
          return rows[0]?.n;
        })
        .toBe(5);
    });
    const all = await waiting;
    expect(all.map((r) => (r.statusCode < 400 ? r.statusCode : r.json().error.code))).toEqual([
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
      'NOT_FOUND',
      'INVALID_ACCESS_CODE',
    ]);
    const saved = await app.db.select().from(ticketComments).where(eq(ticketComments.ticketId, id));
    expect(saved).toEqual([]);
  });

  it('목록을 본 뒤에 도착한 알림은 모두 읽음으로 바꾸지 않는다', async () => {
    const user = await createUser(app.db);
    const headers = await sessionHeaders(app.db, user.id);
    const ticketId = await newTicket();
    const add = (message: string) =>
      app.db.insert(notifications).values({ userId: user.id, ticketId, type: 'COMMENT', message });
    await add('본 알림');
    const list = notificationList.parse(
      (await send('GET', '/notifications', undefined, headers)).json(),
    );
    await add('못 본 알림');
    const res = await send('POST', '/notifications/read', { upTo: list.items[0]?.id }, headers);
    expect(res.statusCode, res.body).toBe(204);
    const after = notificationList.parse(
      (await send('GET', '/notifications', undefined, headers)).json(),
    );
    expect(after.items.map((n) => [n.message, n.readAt !== null])).toEqual([
      ['못 본 알림', false],
      ['본 알림', true],
    ]);
  });
});

describe('장비와 IP', () => {
  it('같은 장비를 동시에 지급하면 한 명에게만 지급된다', async () => {
    const asset = await newAsset();
    const people = await together(PEOPLE, () => createEmployee(app.db));
    const all = await together(PEOPLE, (i) =>
      send(
        'POST',
        `/assets/${asset.id}/assign`,
        { employeeId: people[i]?.id, version: asset.version },
        person(i).headers,
      ),
    );
    expect(outcomes(all)).toEqual(onlyOne(204, PEOPLE, '409 VERSION_CONFLICT'));
    const open = await app.db
      .select()
      .from(assetAssignments)
      .where(eq(assetAssignments.assetId, asset.id));
    expect(open).toHaveLength(1);
  });

  it('같은 IP를 동시에 할당하면 한 명만 성공하고 막힌 시도가 모두 기록된다', async () => {
    await newSubnet('172.29.1.0/24');
    const all = await together(PEOPLE, (i) =>
      send('POST', '/ips', { address: '172.29.1.10', purpose: `용도${i}` }, person(i).headers),
    );
    expect(outcomes(all)).toEqual(onlyOne(201, PEOPLE, '409 IP_TAKEN'));
    const blocked = await owner
      .select()
      .from(auditLogs)
      .where(
        and(eq(auditLogs.action, 'IP_DUPLICATE_BLOCKED'), eq(auditLogs.entityId, '172.29.1.10')),
      );
    expect(blocked).toHaveLength(PEOPLE - 1);
  });

  it('겹치는 서브넷을 동시에 등록해도 서버 오류 없이 하나만 등록된다', async () => {
    for (let round = 0; round < 8; round++) {
      const all = await together(PEOPLE, (i) =>
        send(
          'POST',
          '/subnets',
          { cidr: `172.28.${round}.0/${24 + (i % 5)}`, name: `겹침${i}` },
          person(i).headers,
        ),
      );
      expect(outcomes(all)).toEqual(onlyOne(201, PEOPLE, '409 SUBNET_OVERLAP'));
    }
  });

  it('두 사람이 두 IP의 MAC을 서로 바꿔 넣어도 서버 오류가 나지 않는다', async () => {
    const subnetId = await newSubnet('172.29.2.0/24');
    for (let round = 0; round < 10; round++) {
      const mac = (n: number) => `5a:cc:00:00:${String(round).padStart(2, '0')}:0${n}`;
      const rows = await app.db
        .insert(ipAddresses)
        .values(
          [1, 2].map((n) => ({
            subnetId,
            address: `172.29.2.${round * 2 + n}`,
            status: 'ASSIGNED' as const,
            purpose: '시험',
            macAddress: mac(n),
          })),
        )
        .returning();
      const all = await together(2, (i) =>
        send(
          'PATCH',
          `/ips/${rows[i]?.id}`,
          { status: 'ASSIGNED', purpose: '시험', macAddress: mac(i === 0 ? 2 : 1), version: 1 },
          person(i).headers,
        ),
      );
      expect(all.map((r) => r.statusCode).filter((s) => s >= 500)).toEqual([]);
    }
  });

  it('서브넷을 지우는 동안 IP를 등록해도 주인 없는 IP가 생기지 않는다', async () => {
    for (let round = 0; round < 8; round++) {
      const id = await newSubnet(`172.27.${round}.0/24`);
      const [removed, added] = await Promise.all([
        send('POST', `/subnets/${id}/delete`, { version: 1 }),
        send('POST', '/ips', { address: `172.27.${round}.5`, purpose: '시험' }, person(1).headers),
      ]);
      const pair = [outcomes([removed])[0], outcomes([added])[0]];
      expect([
        ['409 NETWORK_IN_USE', '201'],
        ['204', '400 IP_NO_SUBNET'],
      ]).toContainEqual(pair);
    }
  });
});

describe('직원 대장', () => {
  it('두 부서를 동시에 같은 이름으로 바꾸면 하나만 바뀐다', async () => {
    for (let round = 0; round < 8; round++) {
      const rows = await app.db
        .insert(departments)
        .values([0, 1].map((n) => ({ code: `CC${key}${round}${n}`, name: `전${key}${round}${n}` })))
        .returning();
      const name = `같은이름${key}${round}`;
      const all = await together(2, (i) =>
        send(
          'PATCH',
          `/departments/${rows[i]?.id}`,
          { name, from: rows[i]?.name },
          person(i).headers,
        ),
      );
      expect(outcomes(all)).toEqual(onlyOne(204, 2, '409 NAME_TAKEN'));
    }
  });

  it('그 사이 이름이 바뀐 부서는, 본 이름이 다르면 바꾸지 않는다', async () => {
    const seen = `본이름${key}`;
    const [row] = await app.db.insert(departments).values({ code: seen, name: seen }).returning();
    const rename = (name: string, from: string) =>
      send('PATCH', `/departments/${row?.id}`, { name, from });
    // CSV로 만든 부서는 50자를 넘을 수 있다. 그런 이름도 바꿀 수 있어야 한다.
    const long = `긴이름${key}`.padEnd(60, '가');
    expect((await rename(`새이름${key}`, seen)).statusCode).toBe(204);
    expect(outcomes([await rename(`다른이름${key}`, seen)])).toEqual(['409 VERSION_CONFLICT']);
    await app.db
      .update(departments)
      .set({ name: long })
      .where(eq(departments.id, row?.id ?? 0));
    expect((await rename(`짧은이름${key}`, long)).statusCode).toBe(204);
  });

  it('새 부서가 든 직원 파일 둘을 동시에 올려도 둘 다 반영된다', async () => {
    for (let round = 0; round < 6; round++) {
      const names = [0, 1, 2].map((n) => `새부서${key}${round}${n}`);
      const csv = (who: number) =>
        [
          'employeeNo,name,department',
          ...(who === 0 ? names : names.toReversed()).map(
            (d, n) => `C${key}${round}${who}${n},김동시,${d}`,
          ),
        ].join('\n');
      const all = await together(2, (i) =>
        send('POST', '/employees/import', { csv: csv(i), commit: true }, person(i).headers),
      );
      expect(outcomes(all)).toEqual(['200', '200']);
      expect(all.map((r) => r.json().committed)).toEqual([true, true]);
      const saved = await app.db.select().from(departments).where(inArray(departments.name, names));
      expect(saved).toHaveLength(3);
    }
  });
});

it('조회 도중 재배정돼도 권한을 확인한 뒤에 추가된 내용은 섞이지 않는다', async () => {
  const user = await createUser(app.db, { role: 'AGENT', name: '옛 담당자' });
  const headers = await sessionHeaders(app.db, user.id);
  const id = await newTicket({ isSensitive: true, assigneeId: user.id });
  const open = () => send('GET', `/tickets/${id}`, undefined, headers);
  const waiting = async () => {
    const { rows } = await owner.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM pg_locks WHERE relation = 'ticket_feedback'::regclass AND NOT granted`,
    );
    return rows[0]?.n;
  };

  // 부탁 표를 잠가, 권한을 확인한 조회를 부탁을 읽기 직전에 세운다. 그 사이에 재배정하고 새 담당자가 묻는다.
  const blocker = await owner.$client.connect();
  let reading: ReturnType<typeof open>;
  try {
    await blocker.query('BEGIN');
    await blocker.query('LOCK TABLE ticket_feedback IN ACCESS EXCLUSIVE MODE');
    reading = open();
    await expect.poll(waiting).toBe(1);
    await blocker.query('UPDATE tickets SET assignee_id = $1 WHERE id = $2', [person(1).id, id]);
    await blocker.query(
      `INSERT INTO ticket_feedback (ticket_id, asked_by, asked_to, question, created_at) VALUES ($1, $2, $3, '새 질문', now())`,
      [id, person(1).id, person(2).id],
    );
    await blocker.query('COMMIT');
  } finally {
    await blocker.query('ROLLBACK');
    blocker.release();
  }

  const seen = await reading;
  expect(seen.statusCode, seen.body).toBe(200);
  expect(seen.json().assigneeId).toBe(user.id);
  expect(seen.json().feedback).toEqual([]);
  expect((await open()).statusCode).toBe(404);
  const now = await send('GET', `/tickets/${id}`, undefined, person(1).headers);
  expect(now.json().feedback).toMatchObject([{ question: '새 질문' }]);
});

describe('연결 수', () => {
  it('오래 잠겨 있거나 연결이 모자라면 서버 오류가 아니라 다시 시도하라고 알린다', async () => {
    const id = await newTicket();
    const comment = () =>
      send('POST', `/tickets/${id}/comments`, { body: '대기', isInternal: true });
    await owner.transaction(async (tx) => {
      await tx.select().from(tickets).where(eq(tickets.id, id)).for('update');
      expect(outcomes([await comment()])).toEqual(['503 BUSY']);
    });
    const clients = await together(10, () => app.db.$client.connect());
    expect(outcomes([await comment()])).toEqual(['503 BUSY']);
    for (const client of clients) client.release();
    expect(outcomes([await comment()])).toEqual(['204']);
  }, 20_000);

  it('연결 수보다 훨씬 많은 요청이 한꺼번에 와도 오류 없이 처리한다', async () => {
    const id = await newTicket();
    const urls = ['/dashboard', '/tickets', `/tickets/${id}`, '/subnets', '/notifications'];
    const all = await together(150, (i) =>
      send('GET', urls[i % urls.length] ?? '', undefined, person(i).headers),
    );
    expect(outcomes(all)).toEqual(Array.from({ length: 150 }, () => '200'));
    const { rows } = await owner.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM pg_stat_activity WHERE state = 'idle in transaction' AND datname = current_database()`,
    );
    expect(rows[0]?.n).toBe(0);
  });
});
