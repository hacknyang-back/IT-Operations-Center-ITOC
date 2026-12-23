import type {
  auditListResponse,
  TemporaryPassword,
  TicketDetail,
  UserListItem,
} from '@itoc/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { auditLogs, categories, sessions, users } from '../src/db/schema.ts';
import { buildTestApp, connectApp, createEmployee, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
const db = connectApp();
let admin: Awaited<ReturnType<typeof createUser>>;
let headers: Record<string, string>;

beforeAll(async () => {
  await app.ready();
  admin = await createUser(db, { role: 'ADMIN', name: '관리자' });
  headers = await sessionHeaders(db, admin.id);
});
afterAll(async () => {
  // 다른 테스트 파일에 활성 관리자가 남지 않게 한다.
  await db.update(users).set({ isActive: false }).where(eq(users.id, admin.id));
  await app.close();
  await db.$client.end();
});

type Method = 'GET' | 'POST' | 'PATCH';
const send = (method: Method, url: string, payload?: object, as = headers) =>
  app.inject({ method, url, headers: as, payload });
const code = (res: Awaited<ReturnType<typeof send>>) =>
  res.json<{ error: { code: string } }>().error.code;
const find = async (id: number) => {
  const row = (await send('GET', '/api/users')).json<UserListItem[]>().find((u) => u.id === id);
  if (!row) throw new Error('목록에 계정이 없습니다.');
  return row;
};
const login = (loginId: string, password: string) =>
  app.inject({ method: 'POST', url: '/api/auth/login', payload: { loginId, password } });

describe('사용자 관리', () => {
  it('임시 비밀번호로 등록하고, 첫 로그인에서 바꾸게 한다', async () => {
    const employee = await createEmployee(db);
    const loginId = `new-${Date.now()}`;
    const body = { loginId, name: '새 담당자', role: 'AGENT', employeeId: employee.id };
    const res = await send('POST', '/api/users', body);
    expect(res.statusCode).toBe(201);
    const { temporaryPassword } = res.json<TemporaryPassword>();
    const signedIn = await login(loginId, temporaryPassword);
    expect(signedIn.json()).toMatchObject({ user: { mustChangePassword: true } });

    expect(code(await send('POST', '/api/users', { ...body, employeeId: null }))).toBe(
      'LOGIN_ID_TAKEN',
    );
    expect(code(await send('POST', '/api/users', { ...body, loginId: `${loginId}x` }))).toBe(
      'EMPLOYEE_HAS_ACCOUNT',
    );
    expect(code(await send('POST', '/api/users', { ...body, loginId: '한글 아이디' }))).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('비활성화하면 바로 로그아웃되고 다시 로그인할 수 없다', async () => {
    const target = await createUser(db);
    const theirs = await sessionHeaders(db, target.id);
    const change = { name: '이름 변경', role: 'LEAD', employeeId: null };
    const res = await send('PATCH', `/api/users/${target.id}`, {
      ...change,
      isActive: false,
      version: 1,
    });
    expect(res.statusCode).toBe(204);
    expect((await send('GET', '/api/auth/me', undefined, theirs)).statusCode).toBe(401);
    expect(await db.select().from(sessions).where(eq(sessions.userId, target.id))).toEqual([]);
    expect(await find(target.id)).toMatchObject({ name: '이름 변경', isActive: false, version: 2 });

    const stale = await send('PATCH', `/api/users/${target.id}`, {
      ...change,
      isActive: true,
      version: 1,
    });
    expect(code(stale)).toBe('VERSION_CONFLICT');
  });

  it('계정을 끄거나 권한을 낮추면 그 사람이 더 볼 수 없는 요청의 확인코드를 무효로 한다', async () => {
    const [pc] = await db.select().from(categories).where(eq(categories.code, 'PC'));
    const lead = await createUser(db, { role: 'LEAD', name: '이전 팀장' });
    const theirs = await sessionHeaders(db, lead.id);
    const register = async (isSensitive: boolean, as: typeof headers = theirs) => {
      const res = await send(
        'POST',
        '/api/tickets',
        {
          title: '전화로 받은 요청',
          categoryId: pc?.id,
          channel: 'PHONE',
          requesterName: '김직원',
          isSensitive,
        },
        as,
      );
      expect(res.statusCode, res.body).toBe(201);
      return res.json<{ id: number; ticketNo: string; accessCode: string }>();
    };
    const opens = async ({ ticketNo, accessCode }: { ticketNo: string; accessCode: string }) => {
      const res = await app.inject({
        method: 'POST',
        url: '/api/intake/access',
        headers: { 'x-itoc-client': 'web' },
        payload: { ticketNo, accessCode, remember: false },
      });
      return res.statusCode === 204;
    };
    const sensitive = await register(true);
    const normal = await register(false);
    const others = await register(true, headers);
    const reissue = await send(
      'POST',
      `/api/tickets/${others.id}/access-code`,
      { version: 1 },
      theirs,
    );
    others.accessCode = reissue.json().accessCode;
    const worker = await createUser(db);
    const assigned = { assigneeId: worker.id, version: 1 };
    await send('POST', `/api/tickets/${sensitive.id}/assignee`, assigned);
    const kept = await register(true, headers); // 이 사람이 모르는 코드
    expect(await Promise.all([sensitive, normal, others, kept].map(opens))).toEqual([
      true,
      true,
      true,
      true,
    ]);

    const change = { name: lead.name, employeeId: null };
    const patch = (body: object) => send('PATCH', `/api/users/${lead.id}`, { ...change, ...body });
    expect((await patch({ role: 'AGENT', isActive: true, version: 1 })).statusCode).toBe(204);
    expect(await Promise.all([sensitive, normal, others, kept].map(opens))).toEqual([
      false,
      true,
      false,
      true,
    ]);
    expect((await patch({ role: 'AGENT', isActive: false, version: 2 })).statusCode).toBe(204);
    expect(await Promise.all([normal, kept].map(opens))).toEqual([false, true]);
    const { events } = (await send('GET', `/api/tickets/${normal.id}`)).json<TicketDetail>();
    expect(events.at(-1)).toMatchObject({ type: 'ACCESS_CODE', toValue: 'REVOKED' });
  });

  it('비밀번호를 초기화하면 잠금이 풀리고 열린 로그인이 모두 끊긴다', async () => {
    const target = await createUser(db, {
      failedLoginCount: 5,
      lockedUntil: new Date(Date.now() + 600_000),
    });
    const theirs = await sessionHeaders(db, target.id);
    const res = await send('POST', `/api/users/${target.id}/reset-password`, { version: 1 });
    const { temporaryPassword } = res.json<TemporaryPassword>();
    expect((await send('GET', '/api/auth/me', undefined, theirs)).statusCode).toBe(401);
    expect((await login(target.loginId, temporaryPassword)).statusCode).toBe(200);
    expect(await find(target.id)).toMatchObject({ mustChangePassword: true, lockedUntil: null });
    const [{ expiresAt } = { expiresAt: null }] = await db
      .select({ expiresAt: users.temporaryPasswordExpiresAt })
      .from(users)
      .where(eq(users.id, target.id));
    const hours = ((expiresAt?.getTime() ?? 0) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);

    // 임시 비밀번호와 해시는 감사 로그 어디에도 없다.
    const [row] = await db.select().from(users).where(eq(users.id, target.id));
    const logs = JSON.stringify(await db.select().from(auditLogs));
    expect(logs).toContain('PASSWORD_RESET');
    expect(logs).not.toContain(temporaryPassword);
    expect(logs).not.toContain(row?.passwordHash);
    expect(logs).not.toContain('argon2');
  });

  it('본인의 역할·사용 여부·비밀번호는 바꿀 수 없고 이름은 바꿀 수 있다', async () => {
    const { version } = await find(admin.id);
    const url = `/api/users/${admin.id}`;
    const body = { name: '관리자', role: 'ADMIN', employeeId: null, isActive: true, version };
    expect(code(await send('PATCH', url, { ...body, role: 'LEAD' }))).toBe('OWN_ACCOUNT');
    expect(code(await send('PATCH', url, { ...body, isActive: false }))).toBe('OWN_ACCOUNT');
    expect(code(await send('POST', `${url}/reset-password`, { version }))).toBe('OWN_ACCOUNT');
    expect((await send('PATCH', url, { ...body, name: '관리자 2' })).statusCode).toBe(204);
  });

  it('두 관리자가 동시에 서로를 내려도 관리자가 남는다', async () => {
    const pair = [
      await createUser(db, { role: 'ADMIN' }),
      await createUser(db, { role: 'ADMIN' }),
    ] as const;
    const as = [await sessionHeaders(db, pair[0].id), await sessionHeaders(db, pair[1].id)];
    const demote = (target: number, by?: Record<string, string>) =>
      send(
        'PATCH',
        `/api/users/${target}`,
        { name: '강등', role: 'AGENT', employeeId: null, isActive: true, version: 1 },
        by,
      );
    const results = await Promise.all([demote(pair[1].id, as[0]), demote(pair[0].id, as[1])]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([204, 403]);
    const roles = [(await find(pair[0].id)).role, (await find(pair[1].id)).role];
    expect(roles.sort()).toEqual(['ADMIN', 'AGENT']);
  });

  it('미완료 건수가 같은 조건의 목록 건수와 같다', async () => {
    const target = await createUser(db);
    const theirs = await sessionHeaders(db, target.id);
    const [category] = await db.select().from(categories).where(eq(categories.code, 'INSPECTION'));
    // 자체 업무는 담당자를 정해 등록하면 바로 배정된다.
    const create = async () => {
      const res = await send('POST', '/api/tickets/internal', {
        title: '서버실 점검',
        description: '온도와 전원을 확인한다.',
        categoryId: category?.id,
        priority: 'P3',
        assigneeId: target.id,
      });
      expect(res.statusCode, res.body).toBe(201);
      return res.json<{ id: number }>().id;
    };
    const move = async (id: number, body: object) => {
      const { version } = (await send('GET', `/api/tickets/${id}`)).json<{ version: number }>();
      const url = `/api/tickets/${id}/transitions`;
      const res = await send('POST', url, { ...body, version }, theirs);
      expect(res.statusCode, res.body).toBe(204);
    };
    const counts = async () => {
      const list = await send('GET', `/api/tickets?status=OPEN&assignee=${target.id}`);
      return [(await find(target.id)).openCount, list.json<{ total: number }>().total];
    };

    expect(await counts()).toEqual([0, 0]);
    await create();
    const done = await create();
    await move(done, { to: 'IN_PROGRESS' });
    expect(await counts()).toEqual([2, 2]);
    await move(done, { to: 'RESOLVED', resolution: '이상 없음' }); // 끝난 업무는 세지 않는다.
    expect(await counts()).toEqual([1, 1]);
  });

  it('팀장과 담당자는 계정을 볼 수도 바꿀 수도 없다', async () => {
    for (const role of ['LEAD', 'AGENT'] as const) {
      const as = await sessionHeaders(db, (await createUser(db, { role })).id);
      expect((await send('GET', '/api/users', undefined, as)).statusCode).toBe(403);
      const res = await send('POST', `/api/users/${admin.id}/reset-password`, { version: 1 }, as);
      expect(res.statusCode).toBe(403);
    }
  });
});

describe('감사 로그', () => {
  const list = async (query: string, as = headers) =>
    (await send('GET', `/api/audit-logs?${query}`, undefined, as)).json<
      z.input<typeof auditListResponse>
    >();

  it('대상·행위·행위자로 찾고 변경 전후와 이름을 보여 준다', async () => {
    const target = await createUser(db, { name: '이전 이름' });
    await send('PATCH', `/api/users/${target.id}`, {
      name: '새 이름',
      role: 'AGENT',
      employeeId: null,
      isActive: true,
      version: 1,
    });
    const today = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
    const { items, total } = await list(
      `entityType=user&entityId=${target.id}&action=USER_UPDATE&actorId=${admin.id}&from=${today}&to=${today}`,
    );
    expect(total).toBe(1);
    expect(items[0]).toMatchObject({
      entityLabel: '새 이름',
      actorId: admin.id,
      actorRole: 'ADMIN',
      before: { name: '이전 이름' },
      after: { name: '새 이름' },
    });
    expect((await list(`entityId=${target.id}&entityType=user&to=2020-01-01`)).total).toBe(0);
  });

  it('번호가 아닌 대상(IP)과 대상이 없는 기록도 함께 나온다', async () => {
    const base = { actorId: admin.id, actorRole: 'ADMIN' };
    await db.insert(auditLogs).values([
      { ...base, action: 'IP_RELEASE', entityType: 'ip', entityId: '10.99.0.7' },
      { ...base, action: 'ASSET_EXPORT' },
      { ...base, action: 'ASSET_UPDATE', entityType: 'asset', entityId: '99999999' },
    ]);
    const { items } = await list(`actorId=${admin.id}&pageSize=3`);
    expect(items.map((i) => i.entityLabel)).toEqual([null, null, '10.99.0.7']);
  });

  it('팀장은 볼 수 있고 담당자는 볼 수 없으며, 고치는 API는 없다', async () => {
    const lead = await sessionHeaders(db, (await createUser(db, { role: 'LEAD' })).id);
    const agent = await sessionHeaders(db, (await createUser(db)).id);
    expect((await list('pageSize=1', lead)).items).toHaveLength(1);
    expect((await send('GET', '/api/audit-logs', undefined, agent)).statusCode).toBe(403);
    expect((await send('GET', '/api/audit-logs?action=없는행위')).statusCode).toBe(400);
    expect((await send('POST', '/api/audit-logs', {})).statusCode).toBe(404);
  });
});
