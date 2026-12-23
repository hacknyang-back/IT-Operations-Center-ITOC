import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { errorResponse, healthResponse } from '@itoc/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { buildApp } from '../src/app.ts';
import { users } from '../src/db/schema.ts';
import { logger } from '../src/lib/logger.ts';
import { buildTestApp, testOptions } from './helpers.ts';

describe('공통 처리', () => {
  const app = buildTestApp();
  const probes: FastifyPluginAsyncZod = async (scope) => {
    scope.post(
      '/probe',
      { config: { access: 'public' }, schema: { body: z.object({ title: z.string().min(1) }) } },
      async () => ({}),
    );
    scope.get('/boom', { config: { access: 'public' } }, async () => {
      throw new Error('내부 비밀 정보');
    });
  };

  beforeAll(async () => {
    app.register(probes);
    await app.ready();
  });
  afterAll(() => app.close());

  it('헬스체크가 실제 DB 시각을 돌려준다', async () => {
    const res = await app.inject('/api/health');
    expect(res.statusCode).toBe(200);
    const { dbTime, commit, codeCommit } = healthResponse.parse(res.json());
    expect(codeCommit).toMatch(/^[0-9a-f]{7}$/); // Security & Trust가 점검한 코드와 비교한다.
    expect(commit).toMatch(/^[0-9a-f]{7}$/);
    expect(Math.abs(Date.now() - Date.parse(dbTime))).toBeLessThan(60_000);
  });

  it('없는 경로는 공통 오류 형식의 404', async () => {
    const res = await app.inject('/api/none');
    expect(res.statusCode).toBe(404);
    expect(errorResponse.parse(res.json()).error.code).toBe('NOT_FOUND');
  });

  it('검증 실패는 필드 위치를 담은 400', async () => {
    const res = await app.inject({ method: 'POST', url: '/probe', payload: { title: '' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatchObject({
      code: 'VALIDATION_ERROR',
      details: [{ path: '/title' }],
    });
  });

  it('깨진 JSON은 500이 아니라 400', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/probe',
      headers: { 'content-type': 'application/json' },
      payload: '{',
    });
    expect(res.statusCode).toBe(400);
    errorResponse.parse(res.json());
  });

  it('예상 못 한 오류는 내부 메시지를 숨긴 500', async () => {
    const res = await app.inject('/boom');
    expect(res.statusCode).toBe(500);
    expect(res.body).not.toContain('비밀');
    expect(errorResponse.parse(res.json()).error.code).toBe('INTERNAL_ERROR');
  });
});

it('서버 로그에는 원인을 찾을 값만 남고 저장하려던 내용은 남지 않는다', async () => {
  const lines: string[] = [];
  const stream = { write: (line: string) => void lines.push(line) };
  const app = buildApp(testOptions, { logger: { ...logger, stream } });
  const fail = (url: string, work: () => Promise<unknown>) =>
    app.register(async (scope) => {
      scope.get(url, { config: { access: 'public' } }, work);
    });
  // 열거형에 없는 값과 NOT NULL 위반: PostgreSQL 문구와 detail에 값이 들어간다.
  const values = { loginId: '민감한-아이디', name: '민감한-이름', passwordHash: '민감한-해시' };
  fail('/enum', () => app.db.insert(users).values({ ...values, role: '민감한-역할' as 'ADMIN' }));
  fail('/null', () => app.db.insert(users).values({ ...values, role: null as never }));
  fail('/plain', async () => {
    throw new Error('일반 오류', { cause: new Error('원인') });
  });
  for (const url of ['/enum', '/null', '/plain'])
    expect((await app.inject(url)).statusCode).toBe(500);
  await app.close();

  const logs = lines.map((l) => JSON.parse(l) as { level: number; msg: string; err?: object });
  const errors = logs.filter((l) => l.level === 50);
  expect(errors).toHaveLength(3);
  expect(lines.join('')).not.toContain('민감한');
  expect(errors[0]?.err).toMatchObject({
    query: expect.stringContaining('insert into "users"'),
    cause: { code: '22P02' },
  });
  expect(errors[1]?.err).toMatchObject({
    cause: { code: '23502', table: 'users', column: 'role' },
  });
  expect(errors[2]?.err).toMatchObject({
    message: '일반 오류',
    cause: { message: '원인' },
    stack: expect.stringContaining('app.test.ts'),
  });
});

it('DB에 연결할 수 없으면 503', async () => {
  const app = buildTestApp({ databaseUrl: 'postgresql://nobody:x@127.0.0.1:1/none' });
  const res = await app.inject('/api/health');
  expect(res.statusCode).toBe(503);
  expect(errorResponse.parse(res.json()).error.code).toBe('DB_UNAVAILABLE');
  await app.close();
});
