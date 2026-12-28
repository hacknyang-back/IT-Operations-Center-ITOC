import { randomUUID } from 'node:crypto';
import type { BlockReport, SkillRow } from '@itoc/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp, createUser, sessionHeaders } from './helpers.ts';

const app = buildTestApp();
const key = Date.now().toString(36);
let lead: Record<string, string>;
let agent: Record<string, string>;
let token: string;
let deviceId: number;

const staff = (method: 'GET' | 'POST', url: string, payload?: object, headers = lead) =>
  app.inject({ method, url: `/api/ai${url}`, headers, payload });
const guard = (method: 'GET' | 'POST', url: string, payload?: object, bearer = token) =>
  app.inject({
    method,
    url: `/api/ai-guard${url}`,
    payload,
    headers: { authorization: `Bearer ${bearer}` },
  });
const hashOf = (letter: string) => `${letter.repeat(8)}${Date.now().toString(16)}`.padEnd(64, '0');
const approvedHashes = async () =>
  (await guard('GET', '/approved')).json().skills.map((s: { hash: string }) => s.hash) as string[];
const block = (uid: string = randomUUID()): BlockReport => ({
  guardVersion: '1.0.0',
  blocks: [
    {
      uid,
      reason: 'SKILL_NOT_APPROVED',
      tool: 'SKILL',
      skillName: 'bad',
      skillHash: 'a'.repeat(64),
      occurredAt: new Date(),
    },
  ],
});

beforeAll(async () => {
  await app.ready();
  lead = await sessionHeaders(app.db, (await createUser(app.db, { role: 'LEAD' })).id);
  agent = await sessionHeaders(app.db, (await createUser(app.db, { role: 'AGENT' })).id);
  const made = await staff('POST', '/devices', { name: `dev-${key}`, platform: 'LINUX' });
  if (made.statusCode !== 201) throw new Error(made.body);
  ({ token, id: deviceId } = made.json());
});
afterAll(() => app.close());

describe('문지기 PC', () => {
  it('등록은 팀장부터 하고, 토큰은 등록할 때 말고는 어디에도 나오지 않는다', async () => {
    const denied = await staff('POST', '/devices', { name: 'x', platform: 'LINUX' }, agent);
    expect(denied.statusCode).toBe(403);
    const same = await staff('POST', '/devices', { name: `dev-${key}`, platform: 'LINUX' });
    expect(same.statusCode).toBe(409);
    expect((await staff('GET', '/devices')).body).not.toContain(token);
  });

  it('PC마다 토큰이 다르고, 거둔 토큰은 바로 막힌다', async () => {
    const other = (
      await staff('POST', '/devices', { name: `gone-${key}`, platform: 'WINDOWS' })
    ).json();
    expect(other.token).not.toBe(token);
    expect((await guard('GET', '/approved', undefined, other.token)).statusCode).toBe(200);
    expect((await staff('POST', `/devices/${other.id}/revoke`)).statusCode).toBe(204);
    expect((await guard('GET', '/approved', undefined, other.token)).statusCode).toBe(401);
    expect((await guard('POST', '/blocks', block(), other.token)).statusCode).toBe(401);
    expect((await guard('GET', '/approved')).statusCode).toBe(200);
  });
});

describe('스킬 승인', () => {
  const find = async (hash: string) =>
    (await staff('GET', '/skills?pageSize=200'))
      .json()
      .items.find((s: SkillRow) => s.hash === hash) as SkillRow;
  const decide = async (hash: string, status: string, headers = lead, version?: number) => {
    const skill = await find(hash);
    return staff(
      'POST',
      `/skills/${skill.id}/decision`,
      { version: version ?? skill.version, status, note: '작업방에서 확인' },
      headers,
    );
  };

  it('요청하고 승인해야 목록에 들어가고, 바뀐 묶음은 다른 해시라 목록에 없다', async () => {
    const [hash, changed] = [hashOf('b'), hashOf('c')];
    const body = { name: 'report', hash, fileCount: 2, reasons: ['HAS_SCRIPT'], note: '' };
    expect((await guard('POST', '/skill-requests', body)).json()).toEqual({ status: 'PENDING' });
    expect(await approvedHashes()).not.toContain(hash);
    expect((await decide(hash, 'APPROVED', agent)).statusCode).toBe(403);
    expect((await decide(hash, 'APPROVED')).statusCode).toBe(204);
    expect(await approvedHashes()).toContain(hash);
    expect(await approvedHashes()).not.toContain(changed);
    // 이미 결정한 것을 다시 요청해도 그대로다.
    expect((await guard('POST', '/skill-requests', body)).json()).toEqual({ status: 'APPROVED' });

    expect((await decide(hash, 'APPROVED')).statusCode).toBe(409);
    expect((await decide(hash, 'REVOKED', lead, 1)).statusCode).toBe(409);
    expect((await decide(hash, 'REVOKED')).statusCode).toBe(204);
    expect(await approvedHashes()).not.toContain(hash);
  });
});

describe('막은 기록', () => {
  it('같은 기록을 다시 보내도 한 번만 남는다', async () => {
    const report = block();
    for (let i = 0; i < 2; i++)
      expect((await guard('POST', '/blocks', report)).statusCode).toBe(204);
    const list = (await staff('GET', `/blocks?deviceId=${deviceId}`, undefined, agent)).json();
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({ deviceName: `dev-${key}`, reason: 'SKILL_NOT_APPROVED' });
  });

  it('명령 내용이나 정하지 않은 값은 받지 않는다', async () => {
    const good = block();
    const [first] = good.blocks;
    for (const blocks of [
      [{ ...first, command: 'curl -u me:secret' }],
      [{ ...first, reason: 'OK' }],
      [{ ...first, skillName: '<b>' }],
      [],
    ])
      expect((await guard('POST', '/blocks', { ...good, blocks })).statusCode).toBe(400);
  });
});
