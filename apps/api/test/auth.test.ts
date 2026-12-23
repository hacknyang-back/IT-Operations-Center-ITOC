import { sessionResponse } from '@itoc/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { auditLogs, sessions, users } from '../src/db/schema.ts';
import { hashPassword, verifyPassword } from '../src/lib/password.ts';
import { buildApp } from '../src/app.ts';
import { testAppUrl } from './db-urls.ts';
import {
  attachmentDir,
  buildTestApp,
  createUser,
  sessionHeaders,
  sessionSecret,
} from './helpers.ts';

const PASSWORD = '올바른-비밀번호-1';
const app = buildTestApp();
let passwordHash: string;
let user: typeof users.$inferSelect;
// 테스트마다 다른 IP를 써서 속도 제한이 서로 영향을 주지 않게 한다.
let ip = 0;

beforeAll(async () => {
  await app.ready();
  passwordHash = await hashPassword(PASSWORD);
});
beforeEach(async () => {
  ip += 1;
  user = await createUser(app.db, { passwordHash });
});
afterAll(() => app.close());

const login = (loginId: string, password: string) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/login',
    payload: { loginId, password },
    remoteAddress: `10.9.0.${ip}`,
  });
const me = (headers: Record<string, string>) => app.inject({ url: '/api/auth/me', headers });
const reload = async () => {
  const [row] = await app.db.select().from(users).where(eq(users.id, user.id));
  return row;
};
const auditActions = async () => {
  const rows = await app.db
    .select({ action: auditLogs.action })
    .from(auditLogs)
    .where(and(eq(auditLogs.entityType, 'user'), eq(auditLogs.entityId, String(user.id))))
    .orderBy(auditLogs.id);
  return rows.map((r) => r.action);
};

describe('비밀번호 해시', () => {
  it('같은 비밀번호도 매번 다른 해시가 되고, 맞는 비밀번호만 통과한다', async () => {
    const again = await hashPassword(PASSWORD);
    expect(again).not.toBe(passwordHash);
    expect(again).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword(again, PASSWORD)).toBe(true);
    expect(await verifyPassword(again, `${PASSWORD} `)).toBe(false);
    expect(await verifyPassword('x', PASSWORD)).toBe(false);
  });
});

describe('로그인', () => {
  it('성공하면 안전한 쿠키를 주고, 토큰 원본과 비밀번호 해시는 어디에도 노출하지 않는다', async () => {
    const res = await login(user.loginId.toUpperCase(), PASSWORD);
    expect(res.statusCode).toBe(200);
    expect(sessionResponse.parse(res.json()).user).toMatchObject({ id: user.id, role: 'AGENT' });
    expect(res.body).not.toContain('argon2');
    const [cookie] = res.cookies;
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    const [row] = await app.db.select().from(sessions).where(eq(sessions.userId, user.id));
    expect(row?.id).not.toBe(cookie?.value);
    expect(await auditActions()).toEqual(['LOGIN']);

    const check = await me({ cookie: `${cookie?.name}=${cookie?.value}` });
    expect(check.json()).toEqual(res.json());
  });

  it('틀린 비밀번호, 없는 아이디, 비활성·잠긴 계정은 같은 응답을 받는다', async () => {
    const inactive = await createUser(app.db, { passwordHash, isActive: false });
    const locked = await createUser(app.db, {
      passwordHash,
      lockedUntil: new Date(Date.now() + 60_000),
    });
    const responses = [
      await login(user.loginId, '틀림'),
      await login('없는-아이디', PASSWORD),
      await login(inactive.loginId, PASSWORD),
      await login(locked.loginId, PASSWORD),
      await login(locked.loginId, '틀림'),
    ];
    expect(responses.map((r) => r.statusCode)).toEqual([401, 401, 401, 401, 401]);
    expect(new Set(responses.map((r) => r.body)).size).toBe(1);
  });

  it('빈 입력은 400', async () => {
    expect((await login('', '')).statusCode).toBe(400);
  });

  it('동시에 틀려도 횟수를 놓치지 않고 5회에 잠그며, 10분 뒤 풀린다', async () => {
    await Promise.all(Array.from({ length: 5 }, () => login(user.loginId, '틀림')));
    expect((await reload())?.failedLoginCount).toBe(5);
    expect((await login(user.loginId, PASSWORD)).statusCode).toBe(401);
    expect((await auditActions()).filter((a) => a === 'ACCOUNT_LOCK')).toHaveLength(1);

    await app.db
      .update(users)
      .set({ lockedUntil: new Date(Date.now() - 1000) })
      .where(eq(users.id, user.id));
    expect((await login(user.loginId, '틀림')).statusCode).toBe(401);
    expect(await reload()).toMatchObject({ failedLoginCount: 1, lockedUntil: null });
    expect((await login(user.loginId, PASSWORD)).statusCode).toBe(200);
    expect((await reload())?.failedLoginCount).toBe(0);
  });

  it('비밀번호를 확인하는 사이에 바뀌면 이전 비밀번호로 세션을 만들지 않는다', async () => {
    const newHash = await hashPassword('새로운-비밀번호-2');
    // 로그인이 이전 해시를 읽고 마지막 UPDATE에서 기다리도록 행을 잠가 둔다.
    let pending: ReturnType<typeof login> | undefined;
    await app.db.transaction(async (tx) => {
      await tx.update(users).set({ passwordHash: newHash }).where(eq(users.id, user.id));
      pending = login(user.loginId, PASSWORD);
      void pending.then(() => undefined);
      await tx.execute(sql`select pg_sleep(0.5)`);
    });
    expect((await pending)?.statusCode).toBe(401);
    expect(await app.db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);
  });

  it('긴 브라우저 이름은 줄여서 저장한다', async () => {
    const headers = { 'user-agent': 'A'.repeat(5000) };
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { loginId: user.loginId, password: PASSWORD },
      remoteAddress: `10.9.0.${ip}`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    const [session] = await app.db.select().from(sessions).where(eq(sessions.userId, user.id));
    const [log] = await app.db
      .select()
      .from(auditLogs)
      .where(and(eq(auditLogs.action, 'LOGIN'), eq(auditLogs.entityId, String(user.id))));
    expect([session?.userAgent?.length, log?.userAgent?.length]).toEqual([300, 300]);
  });

  it('임시 비밀번호는 정한 시각까지만 쓸 수 있고, 바꾼 비밀번호에는 기한이 없다', async () => {
    const until = (ms: number) =>
      app.db
        .update(users)
        .set({ temporaryPasswordExpiresAt: new Date(Date.now() + ms), mustChangePassword: true })
        .where(eq(users.id, user.id));
    await until(-1000);
    const expired = await login(user.loginId, PASSWORD);
    expect(expired.statusCode).toBe(401);
    expect(expired.json().error.code).toBe('TEMPORARY_PASSWORD_EXPIRED');
    expect((await login(user.loginId, '틀림')).json().error.code).toBe('INVALID_CREDENTIALS');
    expect(await app.db.select().from(sessions).where(eq(sessions.userId, user.id))).toEqual([]);

    await until(60_000);
    expect((await login(user.loginId, PASSWORD)).statusCode).toBe(200);
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers: await sessionHeaders(app.db, user.id),
      payload: { currentPassword: PASSWORD, newPassword: '새로운-비밀번호-2' },
      remoteAddress: `10.9.0.${ip}`,
    });
    expect(res.statusCode).toBe(204);
    expect(await reload()).toMatchObject({ temporaryPasswordExpiresAt: null });
  });

  it('속도 제한 해제는 시험 서버에서만 켤 수 있다', async () => {
    const options = { databaseUrl: testAppUrl, attachmentDir, sessionSecret, cookieSecure: true };
    const open = buildApp({ ...options, rateLimitOff: true });
    await open.ready();
    const codes = [];
    for (let i = 0; i < 35; i += 1)
      codes.push(
        (await open.inject({ method: 'POST', url: '/api/auth/login', payload: {} })).statusCode,
      );
    await open.close();
    expect(new Set(codes)).toEqual(new Set([400]));

    vi.stubEnv('NODE_ENV', 'production');
    expect(() => buildApp({ ...options, rateLimitOff: true })).toThrow('운영에서는');
    vi.unstubAllEnvs();
  });

  it('한 IP에서 1분에 30회를 넘기면 429', async () => {
    const codes = [];
    for (let i = 0; i < 31; i += 1) codes.push((await login('', '')).statusCode);
    expect(codes.slice(0, 30)).toEqual(Array(30).fill(400));
    expect(codes[30]).toBe(429);
  });
});

describe('세션', () => {
  it('쿠키가 없거나 위조되었거나 만료되면 401', async () => {
    expect((await me({})).statusCode).toBe(401);
    expect((await me({ cookie: 'itoc_session=forged' })).statusCode).toBe(401);
    const headers = await sessionHeaders(app.db, user.id);
    expect((await me(headers)).statusCode).toBe(200);
    await app.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(eq(sessions.userId, user.id));
    expect((await me(headers)).statusCode).toBe(401);
  });

  it('계정을 비활성화하면 기존 세션도 즉시 막힌다', async () => {
    const headers = await sessionHeaders(app.db, user.id);
    await app.db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    expect((await me(headers)).statusCode).toBe(401);
  });

  it('로그아웃하면 같은 쿠키를 다시 쓸 수 없다', async () => {
    const headers = await sessionHeaders(app.db, user.id);
    const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers });
    expect(res.statusCode).toBe(204);
    expect((await me(headers)).statusCode).toBe(401);
    expect(await auditActions()).toEqual(['LOGOUT']);
  });

  it('CSRF 토큰이 없거나 다른 세션의 것이면 변경 요청을 거부한다', async () => {
    const { cookie } = await sessionHeaders(app.db, user.id);
    const other = await sessionHeaders(app.db, user.id);
    for (const headers of [{ cookie }, { ...other, cookie }]) {
      const res = await app.inject({ method: 'POST', url: '/api/auth/logout', headers });
      expect(res.statusCode).toBe(403);
      expect(res.json().error.code).toBe('CSRF_INVALID');
    }
  });
});

describe('화면 설정', () => {
  it('본인의 언어와 테마만 바꾸고, 보내지 않은 값은 그대로 둔다', async () => {
    const [mine, other] = [await createUser(app.db), await createUser(app.db)];
    const headers = await sessionHeaders(app.db, mine.id);
    const patch = (payload: object, h = headers) =>
      app.inject({ method: 'PATCH', url: '/api/auth/me', headers: h, payload });
    expect((await patch({ locale: 'en' })).statusCode).toBe(204);
    expect((await patch({ theme: 'dark' })).statusCode).toBe(204);
    const me = await app.inject({ url: '/api/auth/me', headers });
    expect(me.json().user).toMatchObject({ locale: 'en', theme: 'dark' });
    const otherMe = await app.inject({
      url: '/api/auth/me',
      headers: await sessionHeaders(app.db, other.id),
    });
    expect(otherMe.json().user).toMatchObject({ locale: 'ko', theme: 'system' });

    for (const bad of [{}, { locale: 'jp' }, { role: 'ADMIN' }]) {
      expect((await patch(bad)).statusCode).toBe(400);
    }
    expect((await patch({ locale: 'ko' }, { ...headers, 'x-csrf-token': '' })).statusCode).toBe(
      403,
    );
  });
});

describe('비밀번호 변경', () => {
  const change = (headers: Record<string, string>, currentPassword: string, newPassword: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/change-password',
      headers,
      payload: { currentPassword, newPassword },
      remoteAddress: `10.9.0.${ip}`,
    });

  it('바꾸면 변경 의무와 다른 세션이 사라지고 새 비밀번호로 로그인된다', async () => {
    await app.db.update(users).set({ mustChangePassword: true }).where(eq(users.id, user.id));
    const mine = await sessionHeaders(app.db, user.id);
    const other = await sessionHeaders(app.db, user.id);
    expect((await change(mine, PASSWORD, '새로운-비밀번호-2')).statusCode).toBe(204);
    expect((await me(mine)).json().user.mustChangePassword).toBe(false);
    expect((await me(other)).statusCode).toBe(401);
    expect((await login(user.loginId, PASSWORD)).statusCode).toBe(401);
    expect((await login(user.loginId, '새로운-비밀번호-2')).statusCode).toBe(200);
    expect(await auditActions()).toContain('PASSWORD_CHANGE');
  });

  it('현재 비밀번호를 5회 틀리면 맞는 비밀번호로도 잠시 바꿀 수 없다', async () => {
    const headers = await sessionHeaders(app.db, user.id);
    for (let i = 0; i < 5; i += 1) await change(headers, '틀림', '새로운-비밀번호-2');
    expect((await change(headers, PASSWORD, '새로운-비밀번호-2')).statusCode).toBe(400);
    expect((await reload())?.passwordHash).toBe(passwordHash);
    expect(await auditActions()).toContain('ACCOUNT_LOCK');
  });

  it('같은 비밀번호로는 현재 비밀번호를 확인하지 않고 거부한다', async () => {
    const headers = await sessionHeaders(app.db, user.id);
    const res = await change(headers, '틀렸지만-새것과-같음', '틀렸지만-새것과-같음');
    expect(res.json().error.code).toBe('PASSWORD_UNCHANGED');
    expect((await reload())?.failedLoginCount).toBe(0);
  });

  it('현재 비밀번호를 확인하는 사이에 잠기면 바꾸지 않는다', async () => {
    const headers = await sessionHeaders(app.db, user.id);
    let pending: ReturnType<typeof change> | undefined;
    await app.db.transaction(async (tx) => {
      const lockedUntil = new Date(Date.now() + 600_000);
      await tx.update(users).set({ lockedUntil }).where(eq(users.id, user.id));
      pending = change(headers, PASSWORD, '새로운-비밀번호-2');
      void pending.then(() => undefined);
      await tx.execute(sql`select pg_sleep(0.5)`);
    });
    expect((await pending)?.statusCode).toBe(400);
    expect((await reload())?.passwordHash).toBe(passwordHash);
  });

  it.each([
    ['현재 비밀번호 불일치', '틀림', '새로운-비밀번호-2'],
    ['짧은 새 비밀번호', PASSWORD, '짧음'],
    ['같은 비밀번호', PASSWORD, PASSWORD],
  ])('%s는 400', async (_name, current, next) => {
    const headers = await sessionHeaders(app.db, user.id);
    expect((await change(headers, current, next)).statusCode).toBe(400);
    expect((await reload())?.passwordHash).toBe(passwordHash);
  });
});
