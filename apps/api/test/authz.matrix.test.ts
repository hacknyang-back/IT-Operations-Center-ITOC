import { can, type Permission, PERMISSIONS, USER_ROLES, type UserRole } from '@itoc/shared';
import type { HTTPMethods } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildTestApp, createUser, sessionHeaders } from './helpers.ts';

/** DESIGN.md 4장의 표를 그대로 옮긴 기대값. 공용 표(permissions.ts)와 따로 적어 실수를 잡는다. */
const EXPECTED: Record<Permission, string> = {
  //                 담당자 팀장 관리자
  'ticket.readAll': '✅ ✅ ✅',
  'ticket.work': '✅ ✅ ✅',
  'ticket.internalNote': '✅ ✅ ✅',
  'ticket.createInternal': '✅ ✅ ✅',
  'dashboard.read': '✅ ✅ ✅',
  'report.create': '✅ ✅ ✅',
  'employee.read': '✅ ✅ ✅',
  'employee.write': '❌ ❌ ✅',
  'asset.read': '✅ ✅ ✅',
  'asset.write': '❌ ❌ ✅',
  'network.read': '✅ ✅ ✅',
  'network.write': '❌ ❌ ✅',
  'user.manage': '❌ ❌ ✅',
  'audit.read': '❌ ✅ ✅',
  'ai.read': '✅ ✅ ✅',
  'ai.manage': '❌ ✅ ✅',
};
const cells = (Object.keys(EXPECTED) as Permission[]).flatMap((permission) =>
  EXPECTED[permission]
    .split(' ')
    .map((mark, i) => [permission, USER_ROLES[i] as UserRole, mark === '✅'] as const),
);

const app = buildTestApp();
const routes: { method: HTTPMethods; url: string; access: string }[] = [];
// 실제 라우트를 모두 모은다. 이후 Phase에서 추가되는 라우트도 자동으로 검사 대상이 된다.
app.addHook('onRoute', ({ method, url, config }) => {
  for (const m of [method].flat()) {
    routes.push({ method: m as HTTPMethods, url, access: config?.access ?? '' });
  }
});
app.register(async (scope) => {
  for (const permission of Object.keys(PERMISSIONS) as Permission[]) {
    scope.get(`/probe/${permission}`, { config: { access: permission } }, async () => ({}));
  }
});

const headers = {} as Record<UserRole, Record<string, string>>;
beforeAll(async () => {
  await app.ready();
  for (const role of USER_ROLES) {
    const user = await createUser(app.db, { role });
    headers[role] = await sessionHeaders(app.db, user.id);
  }
});
afterAll(() => app.close());

describe('권한 매트릭스', () => {
  it('공용 표의 모든 권한에 기대값이 있다', () => {
    expect(Object.keys(EXPECTED).sort()).toEqual(Object.keys(PERMISSIONS).sort());
    expect(cells).toHaveLength(Object.keys(PERMISSIONS).length * USER_ROLES.length);
  });

  it.each(cells)('%s × %s → %s', async (permission, role, allowed) => {
    expect(can(role, permission)).toBe(allowed);
    const res = await app.inject({ url: `/probe/${permission}`, headers: headers[role] });
    expect(res.statusCode).toBe(allowed ? 200 : 403);
  });
});

describe('등록된 모든 라우트', () => {
  const fill = (url: string) => url.replaceAll(/:\w+/g, '1');
  const OPEN = ['public', 'requester'];
  const DEVICE = 'device';
  const protectedRoutes = () => routes.filter((r) => !OPEN.includes(r.access));
  const listOf = (access: string) =>
    routes
      .filter((r) => r.access === access && r.method !== 'HEAD')
      .map((r) => `${r.method} ${r.url}`)
      .sort();

  it('로그인 없이 열리는 API는 정해진 목록뿐이다', () => {
    expect(listOf('public')).toEqual(['GET /api/health', 'POST /api/auth/login']);
    expect(listOf('requester')).toEqual([
      'DELETE /api/intake/tickets',
      'DELETE /api/intake/tickets/:ticketNo',
      'DELETE /api/intake/tickets/:ticketNo/attachments/:id',
      'DELETE /api/intake/tickets/:ticketNo/comments/:id',
      'GET /api/intake/ai/context',
      'GET /api/intake/attachments/:id',
      'GET /api/intake/context',
      'GET /api/intake/events',
      'GET /api/intake/tickets',
      'GET /api/intake/tickets/:ticketNo',
      'POST /api/intake/access',
      'POST /api/intake/ai/check-codes',
      'POST /api/intake/ai/checks',
      'POST /api/intake/ai/checks/progress',
      'POST /api/intake/employee',
      'POST /api/intake/tickets',
      'POST /api/intake/tickets/:ticketNo/attachments',
      'POST /api/intake/tickets/:ticketNo/comments',
      'POST /api/intake/tickets/:ticketNo/transitions',
    ]);
  });

  it('PC 토큰으로 열리는 API는 정해진 목록뿐이고, 로그인으로는 열리지 않는다', async () => {
    expect(listOf(DEVICE)).toEqual([
      'GET /api/ai-guard/approved',
      'POST /api/ai-guard/blocks',
      'POST /api/ai-guard/skill-requests',
    ]);
    for (const { method, url } of routes.filter((r) => r.access === DEVICE)) {
      const res = await app.inject({ method, url, headers: headers.ADMIN });
      expect([method, url, res.statusCode]).toEqual([method, url, 401]);
    }
  });

  it('직원 접수의 변경 요청은 다른 사이트에서 보낼 수 없다', async () => {
    const changes = routes.filter((r) => r.access === 'requester' && !/GET|HEAD/.test(r.method));
    for (const { method, url } of changes) {
      const res = await app.inject({ method, url: fill(url) });
      expect([method, url, res.json().error.code]).toEqual([method, url, 'CSRF_INVALID']);
    }
  });

  it('로그인하지 않으면 401', async () => {
    expect(protectedRoutes().map((r) => r.url)).toContain('/api/auth/logout');
    for (const { method, url } of protectedRoutes()) {
      const res = await app.inject({ method, url: fill(url) });
      expect([method, url, res.statusCode]).toEqual([method, url, 401]);
    }
  });

  it('권한이 없는 역할은 403', async () => {
    for (const { method, url, access } of protectedRoutes()) {
      if (access === 'authenticated' || access === DEVICE) continue;
      for (const role of USER_ROLES.filter((r) => !can(r, access as Permission))) {
        const res = await app.inject({ method, url: fill(url), headers: headers[role] });
        expect([method, url, role, res.statusCode]).toEqual([method, url, role, 403]);
      }
    }
  });

  it('비밀번호를 바꿔야 하는 사용자는 인증 관련 API만 쓸 수 있다', async () => {
    const user = await createUser(app.db, { role: 'ADMIN', mustChangePassword: true });
    const pending = await sessionHeaders(app.db, user.id);
    const blocked = await app.inject({ url: '/probe/asset.read', headers: pending });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    expect((await app.inject({ url: '/api/auth/me', headers: pending })).statusCode).toBe(200);
  });

  it('access를 선언하지 않은 라우트가 있으면 서버가 기동하지 않는다', async () => {
    const broken = buildTestApp();
    broken.register(async (scope) => {
      scope.get('/api/forgot', async () => ({}));
    });
    await expect(broken.ready()).rejects.toThrow(/config\.access/);
    await broken.close().catch(() => undefined);
  });
});
