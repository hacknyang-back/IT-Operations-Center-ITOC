import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { listOf, MAX_COMMENTS, requesterTicket, ticketDetail, ticketListItem } from '@itoc/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { InjectOptions } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  appSettings,
  attachments,
  auditLogs,
  categories,
  notifications,
  ticketComments,
  ticketFeedback,
  tickets,
  type users,
} from '../src/db/schema.ts';
import { rememberTicket } from '../src/modules/intake/access.ts';
import { autoCloseTickets } from '../src/modules/tickets/service.ts';
import {
  attachmentDir,
  buildTestApp,
  createUser,
  sessionHeaders,
  sessionSecret,
} from './helpers.ts';

/** 대화, 동료에게 묻기, 자동 종결. 직원 화면에 내부의 말이 새지 않는지를 가장 먼저 본다. */
const app = buildTestApp();
type Headers = Record<string, string>;
type User = typeof users.$inferSelect;
let agent: User;
let other: User;
let lead: User;
let admin: User;
let as: Record<'agent' | 'other' | 'lead' | 'admin', Headers>;
let category: number;

// 이 브라우저가 아무 요청이나 열 수 있게 하는 시험용 통로. 실제 접수는 intake.test.ts가 본다.
app.register(async (scope) => {
  scope.get('/remember/:id', { config: { access: 'public' } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    await app.db.transaction((tx) =>
      rememberTicket(tx, req, reply, { sessionSecret, cookieSecure: true }, Number(id), false),
    );
    return {};
  });
});

beforeAll(async () => {
  await app.ready();
  agent = await createUser(app.db, { name: '박담당' });
  other = await createUser(app.db, { name: '최동료' });
  lead = await createUser(app.db, { role: 'LEAD', name: '이팀장' });
  admin = await createUser(app.db, { role: 'ADMIN' });
  as = {
    agent: await sessionHeaders(app.db, agent.id),
    other: await sessionHeaders(app.db, other.id),
    lead: await sessionHeaders(app.db, lead.id),
    admin: await sessionHeaders(app.db, admin.id),
  };
  const [row] = await app.db.select().from(categories).where(eq(categories.code, 'PC'));
  category = row?.id ?? 0;
});
afterAll(() => app.close());

const send = (
  method: InjectOptions['method'],
  url: string,
  headers: Headers,
  payload?: InjectOptions['payload'],
) => app.inject({ method, url: `/api${url}`, headers, payload });
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
const ok = async (res: ReturnType<typeof send>) => {
  const r = await res;
  expect(r.statusCode, r.body).toBeLessThan(300);
  return r;
};

/** 담당자에게 배정된 요청과, 그것을 여는 직원 브라우저 */
async function open(values: object = {}) {
  const res = await ok(
    send('POST', '/tickets', as.lead, {
      channel: 'PHONE',
      requesterName: '김직원',
      title: '인터넷이 안 돼요',
      categoryId: category,
      ...values,
    }),
  );
  const { id, ticketNo } = res.json() as { id: number; ticketNo: string };
  await ok(send('POST', `/tickets/${id}/assignee`, as.lead, { assigneeId: agent.id, version: 1 }));
  return { id, ticketNo, me: await browserFor(id) };
}
async function browserFor(id: number): Promise<Headers> {
  const { cookies } = await app.inject({ url: `/remember/${id}` });
  return {
    'x-itoc-client': 'web',
    cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; '),
  };
}
const detail = async (id: number, who: Headers = as.agent) =>
  ticketDetail.parse((await ok(send('GET', `/tickets/${id}`, who))).json());
const say = (id: number, body: string, isInternal = false, who = as.agent) =>
  ok(send('POST', `/tickets/${id}/comments`, who, { body, isInternal }));
const reply = (t: { ticketNo: string; me: Headers }, body: string) =>
  ok(send('POST', `/intake/tickets/${t.ticketNo}/comments`, t.me, { body }));
const PNG = Buffer.from('89504e470d0a1a0a00', 'hex');
const upload = (url: string, headers: Headers, name = '화면.png') => {
  const payload = Buffer.concat([
    Buffer.from(
      `--x\r\ncontent-disposition: form-data; name="file"; filename="${name}"\r\ncontent-type: image/png\r\n\r\n`,
    ),
    PNG,
    Buffer.from('\r\n--x--\r\n'),
  ]);
  const type = { 'content-type': 'multipart/form-data; boundary=x' };
  return ok(send('POST', url, { ...headers, ...type }, payload));
};
const unreadOf = async (id: number, who: Headers) => (await detail(id, who)).unreadCount;

describe('직원 화면에 내부의 말이 보이지 않는다', () => {
  it('내부 메모, 동료에게 물은 것과 답, 메모에 딸린 파일이 직원의 어떤 응답에도 없다', async () => {
    const t = await open();
    await say(t.id, '직원에게 보내는 답');
    await say(t.id, '비밀-메모', true);
    await ok(
      send('POST', `/tickets/${t.id}/feedback`, as.agent, {
        askedTo: other.id,
        question: '비밀-질문',
      }),
    );
    const [asked] = (await detail(t.id)).feedback;
    await ok(send('POST', `/feedback/${asked?.id}/answer`, as.other, { answer: '비밀-답' }));
    // 지금은 메모에 파일을 붙이는 길이 없지만, 생기더라도 새지 않아야 한다.
    await upload(`/tickets/${t.id}/attachments`, as.agent, '비밀-파일.png');
    const [memo] = await app.db
      .select()
      .from(ticketComments)
      .where(and(eq(ticketComments.ticketId, t.id), eq(ticketComments.isInternal, true)));
    const [file] = await app.db
      .update(attachments)
      .set({ commentId: memo?.id })
      .where(eq(attachments.ticketId, t.id))
      .returning();

    for (const url of [`/intake/tickets/${t.ticketNo}`, '/intake/tickets']) {
      const res = await ok(send('GET', url, t.me));
      expect(res.body).not.toContain('비밀');
      expect(res.body).not.toContain('최동료');
    }
    const mine = requesterTicket.parse(
      (await send('GET', `/intake/tickets/${t.ticketNo}`, t.me)).json(),
    );
    expect(mine.comments.map((c) => c.body)).toEqual(['직원에게 보내는 답']);
    expect((await send('GET', `/intake/attachments/${file?.id}`, t.me)).statusCode).toBe(404);
    expect(Object.keys(mine)).not.toContain('feedback');
    // IT팀은 모두 본다.
    expect((await detail(t.id, as.other)).comments).toHaveLength(2);
  });

  it('직원은 내부 메모로 쓸 수도, 메모나 남의 메시지를 지울 수도 없다', async () => {
    const t = await open();
    await ok(
      send('POST', `/intake/tickets/${t.ticketNo}/comments`, t.me, {
        body: '글',
        isInternal: true,
      }),
    );
    await say(t.id, '메모', true);
    await say(t.id, '답');
    const { comments } = await detail(t.id);
    expect(comments.map((c) => c.isInternal)).toEqual([false, true, false]);
    for (const c of comments.slice(1)) {
      const res = await send('DELETE', `/intake/tickets/${t.ticketNo}/comments/${c.id}`, t.me);
      expect(res.statusCode).toBe(404);
    }
    expect((await detail(t.id)).comments).toHaveLength(3);
  });

  it('다른 요청을 연 브라우저는 그 요청의 대화를 보거나 지울 수 없다', async () => {
    const [mine, theirs] = [await open(), await open()];
    await reply(theirs, '남의 말');
    await upload(`/intake/tickets/${theirs.ticketNo}/attachments`, theirs.me);
    const d = await detail(theirs.id);
    const [c, a] = [d.comments[0]?.id, d.attachments[0]?.id];
    for (const no of [mine.ticketNo, theirs.ticketNo])
      for (const url of [`comments/${c}`, `attachments/${a}`]) {
        const res = await send('DELETE', `/intake/tickets/${no}/${url}`, mine.me);
        expect([no, url, res.statusCode]).toEqual([no, url, 404]);
      }
    expect((await send('GET', `/intake/tickets/${theirs.ticketNo}`, mine.me)).statusCode).toBe(404);
    expect((await send('GET', `/intake/attachments/${a}`, mine.me)).statusCode).toBe(404);
  });
});

it('SQL처럼 생긴 답글도 글자 그대로 남고, 답이 달라지는 것은 답글 수 한도뿐이다', async () => {
  const t = await open();
  const odd = ["답' AND '1'='1' -- ", "답' AND '1'='2' -- ", "답' OR '1'='1' -- "] as const;
  for (const body of odd) await say(t.id, body);
  // 앞뒤 빈칸은 원래 잘라 저장한다.
  expect((await detail(t.id)).comments.map((c) => c.body)).toEqual(odd.map((b) => b.trim()));

  // 보안 점검이 한도를 채우는 순간의 409를 SQL 주입으로 오인한 적이 있다.
  await app.db
    .insert(ticketComments)
    .values(Array.from({ length: MAX_COMMENTS - 4 }, () => ({ ticketId: t.id, body: '채움' })));
  await say(t.id, odd[2]);
  for (const body of odd) {
    const res = await send('POST', `/tickets/${t.id}/comments`, as.agent, {
      body,
      isInternal: false,
    });
    expect([body, res.statusCode]).toEqual([body, 409]);
  }
});

describe('자기가 쓴 말 지우기', () => {
  it('쓴 사람만 지우고, 감사 기록에는 내용 없이 사실만 남는다', async () => {
    const t = await open();
    await say(t.id, '지울-내용');
    await reply(t, '직원-내용');
    const [mine, theirs] = (await detail(t.id)).comments;
    expect([mine?.mine, theirs?.mine]).toEqual([true, false]);
    expect((await send('DELETE', `/comments/${mine?.id}`, as.other)).statusCode).toBe(404);
    // 팀장도 직원이나 담당자의 말을 지울 수 없다.
    expect((await send('DELETE', `/comments/${theirs?.id}`, as.lead)).statusCode).toBe(404);
    await ok(send('DELETE', `/comments/${mine?.id}`, as.agent));
    expect((await send('DELETE', `/comments/${mine?.id}`, as.agent)).statusCode).toBe(404);
    await ok(send('DELETE', `/intake/tickets/${t.ticketNo}/comments/${theirs?.id}`, t.me));
    expect((await detail(t.id)).comments).toEqual([]);
    const logs = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'COMMENT_DELETE'), eq(auditLogs.entityId, String(t.id))));
    expect(logs.map((l) => l.actorId)).toEqual([agent.id, null]);
    expect(JSON.stringify(logs)).not.toContain('내용');
  });

  it('사진을 지우면 파일과 이력의 이름도 사라진다. 작업 증빙은 여기서 지울 수 없다', async () => {
    const t = await open();
    await upload(`/tickets/${t.id}/attachments`, as.agent, '비밀번호-화면.png');
    const [file] = await app.db.select().from(attachments).where(eq(attachments.ticketId, t.id));
    const path = join(attachmentDir, file?.storageKey.slice(0, 2) ?? '', file?.storageKey ?? '');
    expect(existsSync(path)).toBe(true);
    expect((await send('DELETE', `/attachments/${file?.id}`, as.other)).statusCode).toBe(404);
    await ok(send('DELETE', `/attachments/${file?.id}`, as.agent));
    expect(existsSync(path)).toBe(false);
    const after = await detail(t.id);
    expect(after.attachments).toEqual([]);
    expect(JSON.stringify(after.events)).not.toContain('비밀번호');
    expect(after.events.some((e) => e.type === 'ATTACHMENT' && e.toValue === null)).toBe(true);

    const end = Date.now() - 60_000;
    const log = await ok(
      send('POST', `/tickets/${t.id}/work-logs`, as.agent, {
        startedAt: new Date(end - 600_000).toISOString(),
        endedAt: new Date(end).toISOString(),
        activity: '점검',
      }),
    );
    await upload(`/tickets/${t.id}/attachments?workLogId=${log.json().id}`, as.agent);
    const [proof] = (await detail(t.id)).attachments;
    expect((await send('DELETE', `/attachments/${proof?.id}`, as.agent)).statusCode).toBe(404);
  });

  it('끝난 요청의 말은 지울 수 없다', async () => {
    const t = await open();
    await reply(t, '기록');
    await ok(
      send('POST', `/tickets/${t.id}/transitions`, as.agent, { to: 'CANCELED', version: 2 }),
    );
    const [c] = (await detail(t.id)).comments;
    const res = await send('DELETE', `/intake/tickets/${t.ticketNo}/comments/${c?.id}`, t.me);
    expect(code(res)).toBe('TICKET_CLOSED');
  });
});

describe('안 읽은 메시지', () => {
  it('맡았거나 열어 본 요청에 남이 쓴 말만 세고, 본 데까지만 읽음이 된다', async () => {
    const t = await open();
    await reply(t, '하나');
    await upload(`/intake/tickets/${t.ticketNo}/attachments`, t.me);
    await say(t.id, '내가 쓴 것');
    expect(await unreadOf(t.id, as.agent)).toBe(2);
    expect(await unreadOf(t.id, as.other)).toBe(0); // 맡지도 열어 보지도 않았다.
    const list = listOf(ticketListItem).parse(
      (await send('GET', '/tickets?assignee=me', as.agent)).json(),
    );
    expect(list.items.find((i) => i.id === t.id)?.unreadCount).toBe(2);

    const [first] = (await detail(t.id)).comments;
    const upTo = first?.createdAt.toISOString();
    await ok(send('POST', `/tickets/${t.id}/read`, as.agent, { upTo }));
    expect(await unreadOf(t.id, as.agent)).toBe(1);
    // 미래 시각을 보내도 아직 오지 않은 말은 읽은 것이 되지 않는다.
    await ok(send('POST', `/tickets/${t.id}/read`, as.agent, { upTo: '2099-01-01T00:00:00Z' }));
    await new Promise((done) => setTimeout(done, 5));
    await reply(t, '둘');
    expect(await unreadOf(t.id, as.agent)).toBe(1);
    // 늦게 도착한 옛 읽음은 되돌리지 않는다.
    await ok(send('POST', `/tickets/${t.id}/read`, as.agent, { upTo }));
    expect(await unreadOf(t.id, as.agent)).toBe(1);
  });

  it('1.1에서 올린 첨부(마이크로초까지 저장됨)도 보면 읽음이 된다', async () => {
    const t = await open();
    await app.db.insert(attachments).values({
      ticketId: t.id,
      originalName: '옛 사진.png',
      storageKey: `old-${t.id}`,
      mimeType: 'image/png',
      sizeBytes: 1,
      sha256: 'x',
      createdAt: sql`date_trunc('milliseconds', now()) - interval '1 minute' + interval '400 microseconds'`,
    });
    const file = (await detail(t.id)).attachments[0];
    expect(await unreadOf(t.id, as.agent)).toBe(1);
    const upTo = file?.createdAt.toISOString();
    await ok(send('POST', `/tickets/${t.id}/read`, as.agent, { upTo }));
    expect(await unreadOf(t.id, as.agent)).toBe(0);
  });

  it('볼 수 없는 민감 요청에는 읽음도 남길 수 없다', async () => {
    const t = await open({ isSensitive: true });
    const body = { upTo: new Date().toISOString() };
    expect((await send('POST', `/tickets/${t.id}/read`, as.other, body)).statusCode).toBe(404);
  });
});

describe('동료에게 묻기', () => {
  const ask = (id: number, askedTo: number, who = as.agent) =>
    send('POST', `/tickets/${id}/feedback`, who, { askedTo, question: '어떻게 볼까요?' });
  const list = async (query: string, who: Headers) =>
    (await ok(send('GET', `/feedback?${query}`, who))).json() as {
      items: { ticketId: number; id: number }[];
    };
  const has = async (query: string, who: Headers, ticketId: number) =>
    (await list(query, who)).items.some((i) => i.ticketId === ticketId);

  it('담당자가 묻고 그 동료만 한 번 답한다. 알림이 오간다', async () => {
    const t = await open();
    expect(code(await ask(t.id, agent.id, as.other))).toBe('NOT_ASSIGNEE');
    expect(code(await ask(t.id, agent.id))).toBe('INVALID_REFERENCE');
    await ok(ask(t.id, other.id));
    const [f] = (await detail(t.id)).feedback;
    const answer = (who: Headers) =>
      send('POST', `/feedback/${f?.id}/answer`, who, { answer: '이렇게요' });
    expect((await answer(as.agent)).statusCode).toBe(404);
    expect((await answer(as.lead)).statusCode).toBe(404);
    await ok(answer(as.other));
    expect(code(await answer(as.other))).toBe('FEEDBACK_ANSWERED');
    expect(code(await send('DELETE', `/feedback/${f?.id}`, as.agent))).toBe('FEEDBACK_ANSWERED');
    expect((await detail(t.id)).feedback).toMatchObject([
      { askedByName: '박담당', askedToName: '최동료', answer: '이렇게요' },
    ]);
    const types = async (who: Headers) =>
      (await send('GET', '/notifications', who))
        .json()
        .items.filter((n: { ticketId: number }) => n.ticketId === t.id)
        .map((n: { type: string }) => n.type);
    expect(await types(as.other)).toEqual(['FEEDBACK_ASKED']);
    expect(await types(as.agent)).toContain('FEEDBACK_ANSWERED');
    // 1.1은 모르는 종류가 있으면 알림 화면을 열지 못한다. 되돌릴 때를 위해 아는 값으로 저장한다.
    const saved = await app.db.select().from(notifications).where(eq(notifications.ticketId, t.id));
    expect(new Set(saved.map((n) => n.type))).toEqual(new Set(['ASSIGNED', 'COMMENT']));
  });

  it('요청이 끝나면 할 일에서만 빠지고 이력은 남는다', async () => {
    const t = await open();
    await ok(ask(t.id, other.id));
    expect(await has('view=todo', as.other, t.id)).toBe(true);
    await ok(
      send('POST', `/tickets/${t.id}/transitions`, as.agent, { to: 'CANCELED', version: 2 }),
    );
    expect(await has('view=todo', as.other, t.id)).toBe(false);
    expect(await has('view=history', as.other, t.id)).toBe(true);
    expect(await has('view=history', as.agent, t.id)).toBe(true);
  });

  it('담당자는 남이 주고받은 것을 볼 수 없고, 팀장은 답한 사람을 골라 본다', async () => {
    const t = await open();
    const third = await sessionHeaders(app.db, (await createUser(app.db)).id);
    await ok(ask(t.id, other.id));
    const [f] = (await detail(t.id)).feedback;
    await ok(send('POST', `/feedback/${f?.id}/answer`, as.other, { answer: '네' }));
    const byOther = `answeredBy=${other.id}`;
    expect(await has(byOther, third, t.id)).toBe(false);
    expect((await detail(t.id, third)).feedback).toEqual([]);
    expect((await detail(t.id, as.lead)).feedback).toHaveLength(1);
    expect(await has(byOther, as.lead, t.id)).toBe(true);
    expect(await has('view=history', as.lead, t.id)).toBe(false);
  });

  it('민감 요청은 이미 볼 수 있는 사람에게만 묻고, 묻는다고 볼 수 있게 되지 않는다', async () => {
    const t = await open({ isSensitive: true });
    expect(code(await ask(t.id, other.id))).toBe('FEEDBACK_NOT_VISIBLE');
    await ok(ask(t.id, lead.id));
    expect((await send('GET', `/tickets/${t.id}`, as.other)).statusCode).toBe(404);
    // 담당자가 바뀌면 옛 담당자는 자기가 물은 것도 볼 수 없다.
    await ok(
      send('POST', `/tickets/${t.id}/assignee`, as.lead, { assigneeId: other.id, version: 2 }),
    );
    expect(await has('view=history', as.agent, t.id)).toBe(false);
    const [hidden] = await app.db
      .select()
      .from(notifications)
      .where(eq(notifications.ticketId, t.id))
      .orderBy(notifications.id);
    if (!hidden) throw new Error('배정 알림이 없습니다.');
    expect(hidden.userId).toBe(agent.id);
    for (const body of [{ id: hidden.id }, { upTo: hidden.id }]) {
      await ok(send('POST', '/notifications/read', as.agent, body));
      const [saved] = await app.db
        .select()
        .from(notifications)
        .where(eq(notifications.id, hidden.id));
      expect(saved?.readAt).toBeNull();
    }
    // 그 뒤에 온 답은 지금 담당자에게 알린다. 옛 담당자는 답이 온 것도 알 수 없다.
    const [f] = (await detail(t.id, as.lead)).feedback;
    await ok(send('POST', `/feedback/${f?.id}/answer`, as.lead, { answer: '네' }));
    expect((await detail(t.id, as.other)).feedback).toMatchObject([{ answer: '네' }]);
    const told = async (who: Headers) =>
      (await send('GET', '/notifications', who))
        .json()
        .items.some(
          (n: { ticketId: number; type: string }) =>
            n.ticketId === t.id && n.type === 'FEEDBACK_ANSWERED',
        );
    expect([await told(as.agent), await told(as.other)]).toEqual([false, true]);
  });

  it('잘못 물은 것은 답이 오기 전에 물은 사람만 거둔다', async () => {
    const t = await open();
    await ok(ask(t.id, other.id));
    const [f] = (await detail(t.id)).feedback;
    expect((await send('DELETE', `/feedback/${f?.id}`, as.other)).statusCode).toBe(404);
    await ok(send('DELETE', `/feedback/${f?.id}`, as.agent));
    expect(
      await app.db.select().from(ticketFeedback).where(eq(ticketFeedback.ticketId, t.id)),
    ).toEqual([]);
  });
});

describe('자동 종결 설정', () => {
  const setHours = (autoCloseHours: number, from: number, who = as.admin) =>
    send('PATCH', '/settings', who, { autoCloseHours, from });
  const resolve = async (id: number) => {
    await ok(
      send('POST', `/tickets/${id}/transitions`, as.agent, { to: 'IN_PROGRESS', version: 2 }),
    );
    const body = { to: 'RESOLVED', resolution: '교체', version: 3 };
    await ok(send('POST', `/tickets/${id}/transitions`, as.agent, body));
  };
  /** 해결한 지 이만큼 지난 것으로 만든다. 종결할 시각은 그때 정해진 그대로 함께 옮긴다. */
  const age = async (id: number, hours: number) => {
    const [row] = await app.db.select().from(tickets).where(eq(tickets.id, id));
    if (!row?.resolvedAt || !row.autoCloseAt) throw new Error('해결되지 않은 요청');
    const back = (d: Date) => new Date(d.getTime() - hours * 3_600_000);
    await app.db
      .update(tickets)
      .set({ autoCloseAt: back(row.autoCloseAt), closedAt: null })
      .where(eq(tickets.id, id));
  };
  const status = async (id: number) => (await detail(id)).status;

  it('7일에서 1시간으로 줄여도 이미 기다리던 요청은 원래 시각까지 기다린다', async () => {
    const [waiting, later] = [await open(), await open()];
    await resolve(waiting.id);
    const before = (await detail(waiting.id)).autoCloseAt;
    await age(waiting.id, 24);
    await ok(setHours(1, 168));
    try {
      await resolve(later.id);
      expect(await status(waiting.id)).toBe('RESOLVED');
      await autoCloseTickets(app.db);
      expect(await status(waiting.id)).toBe('RESOLVED');
      expect(before).not.toBeNull();
      // 새로 해결한 요청에는 새 설정이 적용된다.
      await age(later.id, 2);
      await autoCloseTickets(app.db);
      expect(await status(later.id)).toBe('CLOSED');
      expect(await status(waiting.id)).toBe('RESOLVED');
    } finally {
      await ok(setHours(168, 1));
    }
  });

  it('다시 열면 비워지고, 다시 해결하면 처음부터 다시 센다', async () => {
    const t = await open();
    await resolve(t.id);
    await age(t.id, 100);
    const old = (await detail(t.id)).autoCloseAt?.getTime() ?? 0;
    const reopen = { to: 'IN_PROGRESS', reason: '또 안 돼요', version: 4 };
    await ok(send('POST', `/intake/tickets/${t.ticketNo}/transitions`, t.me, reopen));
    expect((await detail(t.id)).autoCloseAt).toBeNull();
    const again = { to: 'RESOLVED', resolution: '다시 교체', version: 5 };
    await ok(send('POST', `/tickets/${t.id}/transitions`, as.agent, again));
    expect((await detail(t.id)).autoCloseAt?.getTime()).toBeGreaterThan(old + 99 * 3_600_000);
  });

  it('1시간부터 30일까지만, 관리자만, 본 값에서만 바꾼다', async () => {
    for (const hours of [0, 721, 1.5])
      expect(code(await setHours(hours, 168))).toBe('VALIDATION_ERROR');
    expect((await setHours(24, 168, as.lead)).statusCode).toBe(403);
    expect(code(await setHours(24, 100))).toBe('VERSION_CONFLICT');
    await ok(setHours(30, 168));
    // 1.1로 되돌렸을 때 더 일찍 닫히지 않도록 날짜는 올려 적는다.
    expect((await app.db.select().from(appSettings))[0]).toMatchObject({
      autoCloseHours: 30,
      autoCloseDays: 2,
    });
    await ok(setHours(168, 30));
  });
});

describe('요청 목록의 숫자 카드', () => {
  it('유형·검색·내 담당과 함께 걸리고, 카드의 수가 목록의 건수와 같다', async () => {
    const title = `카드-${Date.now()}`;
    const [a, b] = [await open({ title }), await open({ title })];
    await ok(
      send('POST', `/tickets/${b.id}/transitions`, as.agent, { to: 'IN_PROGRESS', version: 2 }),
    );
    await ok(
      send('POST', '/tickets', as.lead, {
        channel: 'PHONE',
        requesterName: '김직원',
        title,
        categoryId: category,
      }),
    );
    expect(a.id).toBeGreaterThan(0);
    const base = `q=${encodeURIComponent(title)}&kind=REQUEST&categoryId=${category}`;
    const counts = async (query: string) =>
      (await ok(send('GET', `/tickets/counts?${query}`, as.agent))).json();
    expect(await counts(base)).toEqual({ all: 3, NEW: 1, WORKING: 2, RESOLVED: 0, CLOSED: 0 });
    expect(await counts(`${base}&assignee=me`)).toMatchObject({ all: 2, NEW: 0, WORKING: 2 });
    for (const [status, n] of [
      ['NEW', 1],
      ['WORKING', 2],
      ['CLOSED', 0],
    ] as const) {
      const res = await send('GET', `/tickets?${base}&status=${status}`, as.agent);
      expect([status, res.json().total]).toEqual([status, n]);
    }
  });

  it('배정할 때 보는 업무량을 상태별로 센다', async () => {
    const someone = await createUser(app.db);
    const t = await open();
    const body = { assigneeId: someone.id, version: 2 };
    await ok(send('POST', `/tickets/${t.id}/assignee`, as.lead, body));
    const load = async () =>
      (await ok(send('GET', '/agents', as.lead)))
        .json()
        .find((x: { id: number }) => x.id === someone.id);
    expect(await load()).toMatchObject({ openCount: 1, inProgressCount: 0, doneTodayCount: 0 });
    await ok(
      send('POST', `/tickets/${t.id}/transitions`, as.lead, { to: 'IN_PROGRESS', version: 3 }),
    );
    const done = { to: 'RESOLVED', resolution: '끝', version: 4 };
    expect(await load()).toMatchObject({ openCount: 1, inProgressCount: 1 });
    await ok(send('POST', `/tickets/${t.id}/transitions`, as.lead, done));
    expect(await load()).toMatchObject({ openCount: 0, inProgressCount: 0, doneTodayCount: 1 });
  });

  it('업무량에는 보는 사람이 열 수 있는 요청만 들어간다', async () => {
    const someone = await createUser(app.db);
    const t = await open({ isSensitive: true });
    const body = { assigneeId: someone.id, version: 2 };
    await ok(send('POST', `/tickets/${t.id}/assignee`, as.lead, body));
    const openCount = async (who: Headers) =>
      (await ok(send('GET', '/agents', who)))
        .json()
        .find((x: { id: number }) => x.id === someone.id).openCount;
    expect([await openCount(as.lead), await openCount(as.other)]).toEqual([1, 0]);
  });
});
