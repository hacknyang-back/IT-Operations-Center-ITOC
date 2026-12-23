// OWASP ZAP 역할별 동적 점검. run-all.sh가 ZAP을 켜고 `playwright test --project=dast`로 실행한다.
// E2E가 먼저 프록시를 거쳐 모든 기능을 쓰면, 그 요청을 ZAP이 역할마다 다시 공격한다. 대상은 itoc_test를 쓰는 시험 서버뿐이다.
import { writeFileSync } from 'node:fs';
import { type BrowserContext, expect, test } from '@playwright/test';
import { E2E_PASSWORD } from '../../e2e/helpers.ts';

/** 시험 서버로 고정한다. 주소를 밖에서 받지 않으므로 운영을 공격할 수 없다. */
const TARGET = 'https://localhost:5174';
const { ITOC_ZAP: ZAP = '', ITOC_ZAP_KEY: KEY = '', ITOC_ZAP_OUT: OUT = '' } = process.env;
const API = 'http://127.0.0.1:3100'; // 응답 시간은 프록시 없이 잰다.
const ROLES = ['직원', 'agent01', 'lead', 'admin'] as const;

async function zap(path: string, params: Record<string, string> = {}) {
  const query = new URLSearchParams({ ...params, apikey: KEY });
  const res = await fetch(`${ZAP}/JSON/${path}/?${query}`);
  const body = (await res.json()) as Record<string, unknown>;
  if (!res.ok) throw new Error(`ZAP ${path}: ${JSON.stringify(body)}`);
  return body;
}

interface Alert {
  pluginId: string;
  alert: string;
  risk: string;
  confidence: string;
  method: string;
  url: string;
  param: string;
  evidence: string;
}

/** 이 점검이 보낸 요청의 응답 코드별 건수. 대부분 401·429면 점검한 것이 아니다. */
async function statusCounts(scanId: string) {
  const { messagesIds } = (await zap('ascan/view/messagesIds', { scanId })) as {
    messagesIds: string[];
  };
  const counts: Record<string, number> = {};
  /** 서버가 처리하지 못한 오류(5xx). 어떤 요청이 원인인지 찾을 수 있게 표본을 남긴다. */
  const errors = new Map<string, { count: number; request: string }>();
  for (let i = 0; i < messagesIds.length; i += 100) {
    const { messagesById } = (await zap('core/view/messagesById', {
      ids: messagesIds.slice(i, i + 100).join(','),
    })) as {
      messagesById: { requestHeader: string; requestBody: string; responseHeader: string }[];
    };
    for (const message of messagesById) {
      const status = /^HTTP\/\S+ (\d{3})/.exec(message.responseHeader)?.[1] ?? '000';
      counts[status] = (counts[status] ?? 0) + 1;
      if (status < '500') continue;
      const [method, url] = message.requestHeader.split(' ');
      const where = `${status} ${method} ${new URL(url ?? '', TARGET).pathname.replaceAll(/\d+/g, ':n')}`;
      const seen = errors.get(where);
      if (seen) seen.count += 1;
      else
        errors.set(where, {
          count: 1,
          request: `${message.requestHeader}\n${message.requestBody}`.slice(0, 1_500),
        });
    }
  }
  // 하나도 없으면 집계가 안 되는 것이다. 0건으로 보고 통과시키지 않는다.
  if (messagesIds.length === 0) throw new Error('ZAP이 보낸 요청을 찾지 못했습니다.');
  return { counts, errors: [...errors].map(([where, e]) => ({ where, ...e })) };
}

async function setHeader(name: string, value: string) {
  await zap('replacer/action/removeRule', { description: name }).catch(() => undefined);
  await zap('replacer/action/addRule', {
    description: name,
    enabled: 'true',
    matchType: 'REQ_HEADER',
    matchRegex: 'false',
    matchString: name,
    replacement: value,
  });
}

test('역할별 능동 점검', async ({ browser }) => {
  test.setTimeout(3 * 3_600_000);
  expect(ZAP, 'scripts/security/run-all.sh 04로 실행한다').toMatch(/^http:\/\/127\.0\.0\.1:/);

  // 공격이 계정을 잠그기 전에 모두 로그인해 둔다.
  const sessions = new Map<string, { context: BrowserContext; cookie: string; csrf: string }>();
  for (const role of ROLES) {
    const context = await browser.newContext({ baseURL: TARGET });
    let csrf = '';
    if (role !== '직원') {
      const res = await context.request.post('/api/auth/login', {
        data: { loginId: role, password: E2E_PASSWORD },
      });
      expect(res.ok(), `${role} 로그인`).toBe(true);
      csrf = ((await res.json()) as { csrfToken: string }).csrfToken;
    } else {
      const { formToken, categories } = await (
        await context.request.get('/api/intake/context')
      ).json();
      await new Promise((r) => setTimeout(r, 2_100));
      const created = await context.request.post('/api/intake/tickets', {
        headers: { 'x-itoc-client': 'web' },
        data: {
          formToken,
          retryKey: crypto.randomUUID(),
          name: '홍길동',
          departmentName: '회계팀',
          employeeNo: 'E170',
          title: '보안 점검용 요청',
          description: '',
          categoryId: categories[0].id,
          assetIds: [],
          contactPhone: '',
          locationText: '3층',
          isSensitive: false,
          remember: true,
        },
      });
      expect(created.status(), await created.text()).toBe(201);
    }
    const cookie = (await context.cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
    sessions.set(role, { context, cookie, csrf });
  }

  // E2E가 쓴 로그인 횟수 제한(1분 30회)이 풀린 뒤, 계정이 잠기지 않게 아이디마다 3번씩만 틀린다.
  await new Promise((r) => setTimeout(r, 61_000));
  const timing: { known: number[]; unknown: number[] } = { known: [], unknown: [] };
  const fail = async (loginId: string, into: number[]) => {
    const started = performance.now();
    // nosemgrep: typescript.react.security.react-insecure-request.react-insecure-request -- 같은 컴퓨터(127.0.0.1)의 시험 서버, 암호화할 구간이 없다.
    const res = await fetch(`${API}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ loginId, password: 'wrong-password' }),
    });
    await res.arrayBuffer();
    into.push(performance.now() - started);
    expect(res.status).toBe(401);
  };
  for (let i = 0; i < 3; i++)
    for (const id of ['agent01', 'agent02', 'agent03', 'lead']) {
      await fail(id, timing.known);
      await fail(`nobody-${id}-${i}`, timing.unknown);
    }

  // 로그아웃·비밀번호 변경은 점검하는 세션 자체를 끊으므로 뺀다.
  const ALWAYS_EXCLUDED = [
    '.*/api/auth/logout.*',
    '.*/api/auth/change-password.*',
    '^(?!https://localhost:5174/).*',
  ];
  await zap('ascan/action/disableScanners', { ids: '40026' }); // DOM XSS: 별도 브라우저가 필요하다.

  const roles: {
    role: string;
    requests: number;
    status: Record<string, number>;
    alive: boolean;
  }[] = [];
  const serverErrors: { role: string; where: string; count: number; request: string }[] = [];
  // 직원은 담당자 API를 쓸 수 없는 것이 정상이므로 접수·로그인·상태 API만, 담당자는 접수 API를 뺀 나머지를 공격한다.
  const scope = (role: string) =>
    role === '직원'
      ? { urls: ['/api/intake', '/api/auth', '/api/health'], exclude: [] }
      : { urls: ['/api'], exclude: ['.*/api/intake/.*'] };
  for (const role of ROLES) {
    const session = sessions.get(role);
    if (!session) throw new Error(role);
    await setHeader('Cookie', session.cookie);
    await setHeader('X-CSRF-Token', session.csrf || 'none');
    await setHeader('X-Itoc-Client', 'web'); // 직원 접수 API가 요구한다.
    await zap('ascan/action/clearExcludedFromScan');
    for (const regex of [...ALWAYS_EXCLUDED, ...scope(role).exclude])
      await zap('ascan/action/excludeFromScan', { regex });
    const status: Record<string, number> = {};
    for (const path of scope(role).urls) {
      const { scan } = await zap('ascan/action/scan', { url: `${TARGET}${path}`, recurse: 'true' });
      for (let progress = 0; progress < 100;) {
        await new Promise((r) => setTimeout(r, 5_000));
        progress = Number((await zap('ascan/view/status', { scanId: String(scan) })).status);
      }
      const done = await statusCounts(String(scan));
      for (const [code, n] of Object.entries(done.counts)) status[code] = (status[code] ?? 0) + n;
      for (const e of done.errors) serverErrors.push({ role, ...e });
    }
    const alive = (
      await session.context.request.get(role === '직원' ? '/api/intake/tickets' : '/api/auth/me')
    ).ok();
    roles.push({
      role,
      requests: Object.values(status).reduce((a, b) => a + b, 0),
      status,
      alive,
    });
  }

  const { alerts } = (await zap('core/view/alerts', { baseurl: TARGET })) as { alerts: Alert[] };
  const { version } = await zap('core/view/version');
  writeFileSync(
    OUT,
    JSON.stringify(
      { version, codeCommit: process.env.ITOC_ZAP_COMMIT, timing, roles, serverErrors, alerts },
      null,
      1,
    ),
  );
  for (const { context } of sessions.values()) await context.close();
});
