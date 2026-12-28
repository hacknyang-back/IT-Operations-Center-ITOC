// UI 화면 감사(docs/QUALITY_GATES.md 5절): 모든 라우트 × 역할 × 폭 3 × 테마 2 × 언어 2.
// 전체 실행 `pnpm ui:audit`, 일부만 `pnpm ui:audit -g /reports`. 결과는 test-results/ui-audit.ndjson에 쌓인다.
import { appendFileSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { E2E_PASSWORD } from '../e2e/helpers.ts';

const ROOT = new URL('..', import.meta.url);
const WIDTHS = [1440, 768, 390];
const THEMES = ['light', 'dark'] as const;
const LOCALES = ['ko', 'en'] as const;
const STAFF = ['agent01', 'lead', 'admin'] as const;
type Role = '직원' | (typeof STAFF)[number];

interface Samples {
  request: number;
  internal: number;
  laptop: number;
  switch: number;
  subnet: number;
  address: string;
  ticketNo: string;
  check: number;
}

/** 라우트마다 열 주소. 새 라우트를 여기에 넣지 않으면 감사가 실패한다. */
const ROUTES: Record<string, { roles: readonly Role[]; urls: (s: Samples) => string[] }> = {
  '/': { roles: ['직원'], urls: () => ['/'] },
  '/lookup': { roles: ['직원'], urls: () => ['/lookup'] },
  // 기억된 요청과, 확인코드를 묻는 화면
  '/requests/$ticketNo': {
    roles: ['직원'],
    urls: (s) => [`/requests/${s.ticketNo}`, '/requests/REQ-2020-99999'],
  },
  '/ai/': { roles: ['직원'], urls: () => ['/ai'] },
  '/ai/manual': { roles: ['직원'], urls: () => ['/ai/manual'] },
  '/ai/check': { roles: ['직원'], urls: () => ['/ai/check'] },
  '/ai/report': { roles: ['직원'], urls: () => ['/ai/report'] },
  '/login': { roles: ['직원'], urls: () => ['/login'] },
  '/change-password': { roles: ['admin'], urls: () => ['/change-password'] },
  '/dashboard': { roles: STAFF, urls: () => ['/dashboard'] },
  '/tickets/': { roles: STAFF, urls: () => ['/tickets?status=OPEN', '/tickets?q=없는검색어'] },
  '/tickets/$id': {
    roles: STAFF,
    urls: (s) => [`/tickets/${s.request}`, `/tickets/${s.internal}`],
  },
  '/tickets/new': { roles: STAFF, urls: () => ['/tickets/new'] },
  '/notifications': { roles: STAFF, urls: () => ['/notifications'] },
  '/feedback': { roles: STAFF, urls: () => ['/feedback?view=todo', '/feedback?view=history'] },
  '/seats': { roles: STAFF, urls: () => ['/seats', '/seats?q=없는검색어'] },
  '/reports': {
    roles: STAFF,
    urls: () => ['', '&view=ai'].map((v) => `/reports?from=2026-11-01&to=2026-11-30${v}`),
  },
  '/assets/': { roles: STAFF, urls: () => ['/assets'] },
  '/assets/$id': { roles: STAFF, urls: (s) => [`/assets/${s.laptop}`, `/assets/${s.switch}`] },
  // 담당자와 팀장에게는 '페이지를 찾을 수 없습니다'가 나와야 한다.
  '/assets/new': { roles: STAFF, urls: () => ['/assets/new'] },
  '/employees': { roles: STAFF, urls: () => ['/employees'] },
  '/network/': { roles: STAFF, urls: () => ['/network'] },
  '/network/$id': {
    roles: STAFF,
    urls: (s) => [`/network/${s.subnet}`, `/network/${s.subnet}?address=${s.address}`],
  },
  '/network/ips': { roles: STAFF, urls: () => ['/network/ips'] },
  // 담당자에게는 둘 다, 팀장에게는 계정 관리가 '페이지를 찾을 수 없습니다'여야 한다.
  '/users': { roles: STAFF, urls: () => ['/users'] },
  '/audit': { roles: STAFF, urls: () => ['/audit', '/audit?action=USER_UPDATE&to=2020-01-01'] },
  '/trust': { roles: ['직원'], urls: () => ['/trust'] },
  // 담당자에게는 '페이지를 찾을 수 없습니다'여야 한다.
  '/security': { roles: STAFF, urls: () => ['/security'] },
  '/ai-security/': {
    roles: STAFF,
    urls: () =>
      ['pcs', 'results', 'skills', 'blocks', 'devices'].map((v) => `/ai-security?view=${v}`),
  },
  '/ai-security/$id': { roles: STAFF, urls: (s) => [`/ai-security/${s.check}`] },
  '/network/duplicates': { roles: STAFF, urls: () => ['/network/duplicates'] },
};

/** 정상 동작이지만 브라우저가 오류로 찍는 응답. docs/UI_AUDIT.md에도 적는다. */
const EXPECTED: readonly { status: number; url: RegExp; page: RegExp }[] = [
  { status: 401, url: /\/api\/auth\/me$/, page: /^\/login/ },
  { status: 404, url: /\/api\/intake\/tickets\/REQ-2020-99999$/, page: /^\/requests\/REQ-2020/ },
];

// ── 검출기 ──

const json = (path: string) => JSON.parse(readFileSync(new URL(path, ROOT), 'utf8')) as object;
/** 번역 키의 첫 마디(예: 'filter', 'assetType'). 'filter.xyz' 꼴로 화면에 나온 글자를 키로 본다. */
const KEY_ROOTS = [
  ...readdirSync(new URL('apps/web/src/i18n/ko', ROOT)).flatMap((f) =>
    Object.keys(json(`apps/web/src/i18n/ko/${f}`)),
  ),
  ...Object.keys(json('packages/shared/labels/ko.json')),
];

/** 화면 안에서 도는 검사. 찾은 문제를 글로 돌려준다. */
function inspect({ keyRoots, locale }: { keyRoots: string[]; locale: string }) {
  const found = new Set<string>();
  const roots = new Set(keyRoots);
  const name = (el: Element) =>
    `${el.tagName.toLowerCase()}.${[...el.classList].slice(0, 3).join('.')}`;
  const scrolls = (el: Element) => /auto|scroll|hidden|clip/.test(getComputedStyle(el).overflowX);
  /** 화면에 보이지 않게 둔 요소(sr-only, 닫힌 팝오버 등) */
  const hidden = (el: Element) =>
    !el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ||
    el.closest('.sr-only') !== null;

  for (const el of [
    document.documentElement,
    ...document.querySelectorAll('.hn-main, dialog[open]'),
  ])
    if (el.scrollWidth > el.clientWidth + 1)
      found.add(`가로 넘침: ${name(el)} ${el.scrollWidth} > ${el.clientWidth}`);

  for (const box of document.querySelectorAll('.hn-panel, dialog[open]')) {
    const edge = box.getBoundingClientRect();
    // Ember의 지표 칸은 테두리도 배경도 없고, 큰 숫자를 이름과 눈으로 맞추려고 왼쪽으로 4px 당긴다(공통 디자인).
    const { backgroundColor, borderLeftWidth, boxShadow } = getComputedStyle(box);
    const drawn =
      backgroundColor !== 'rgba(0, 0, 0, 0)' || borderLeftWidth !== '0px' || boxShadow !== 'none';
    const slack = drawn ? 1 : 5;
    for (const el of box.querySelectorAll('*')) {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || hidden(el) || el.closest('[popover]')) continue;
      if (rect.right <= edge.right + 1 && rect.left >= edge.left - slack) continue;
      let parent = el.parentElement;
      while (parent && parent !== box && !scrolls(parent)) parent = parent.parentElement;
      if (parent === box)
        found.add(`카드 밖으로 넘침: ${name(el)} "${el.textContent.slice(0, 30)}"`);
    }
  }

  const checkText = (text: string, where: string) => {
    if (/^\w+(\.\w+)+$/.test(text) && roots.has(text.split('.')[0] ?? ''))
      found.add(`번역 키 노출: ${text}`);
    if (locale === 'en' && /[가-힣]/.test(text)) found.add(`영어 화면의 한국어(${where}): ${text}`);
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    const text = node.textContent?.trim() ?? '';
    if (!text || !el || el.closest('script, style') || hidden(el)) continue;
    if (!el.closest('[translate="no"]')) checkText(text, '글자');
    const range = document.createRange();
    range.selectNodeContents(node);
    const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
    if (text.length >= 4 && lines >= 3 && text.length / lines < 2)
      found.add(`세로로 깨진 글자: "${text.slice(0, 20)}" ${lines}줄`);
  }
  for (const attr of ['aria-label', 'title', 'placeholder', 'alt'])
    for (const el of document.querySelectorAll(`[${attr}]`)) {
      const text = el.getAttribute(attr) ?? '';
      // '담당자 A 빼기'처럼 데이터가 섞이는 이름은 영어 문구 안의 데이터로 본다.
      if (!el.closest('[translate="no"]') && !/[a-z]{3}/i.test(text)) checkText(text, attr);
    }
  for (const img of document.images)
    if (img.complete && img.naturalWidth === 0)
      found.add(`깨진 이미지: ${img.getAttribute('src')}`);
  return [...found];
}

/** 콘솔 오류·HTTP 오류·외부 요청을 모은다. */
function listen(page: Page, origin: string) {
  const found = new Set<string>();
  const expected = (status: number, url: string) =>
    EXPECTED.some(
      (e) => e.status === status && e.url.test(url) && e.page.test(new URL(page.url()).pathname),
    );
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const status = Number(/status of (\d+)/.exec(msg.text())?.[1]);
    if (!expected(status, msg.location().url)) found.add(`콘솔 오류: ${msg.text().slice(0, 200)}`);
  });
  page.on('pageerror', (err) => found.add(`스크립트 오류: ${err.message}`));
  page.on('response', (res) => {
    if (res.status() >= 400 && !expected(res.status(), res.url()))
      found.add(`HTTP ${res.status()}: ${res.request().method()} ${new URL(res.url()).pathname}`);
  });
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.origin !== origin)
      found.add(`외부 요청: ${url.origin}`);
  });
  return () => {
    const all = [...found];
    found.clear();
    return all;
  };
}

async function accessibility(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  return violations.flatMap((v) =>
    v.nodes.slice(0, 5).map((n) => {
      const data = n.any[0]?.data as { contrastRatio?: number } | undefined;
      const ratio = data?.contrastRatio ? ` ${data.contrastRatio}:1` : '';
      return `접근성 ${v.id}${ratio}: ${n.target.join(' ')}`;
    }),
  );
}

// ── 준비: 역할마다 한 번만 로그인한다 ──

const contexts = new Map<Role, BrowserContext>();
let samples: Samples;

test.beforeAll(async ({ browser, baseURL }, { workerIndex }) => {
  const options = { baseURL, locale: 'ko-KR', timezoneId: 'Asia/Seoul' };
  for (const loginId of STAFF) {
    const context = await browser.newContext(options);
    const res = await context.request.post('/api/auth/login', {
      data: { loginId, password: E2E_PASSWORD },
    });
    expect(res.ok(), `${loginId} 로그인`).toBe(true);
    contexts.set(loginId, context);
  }
  const api = contexts.get('agent01')?.request;
  const first = async (path: string) => {
    const body = await (await api?.get(path))?.json();
    return (body.items ?? body)[0];
  };
  const ip = await first('/api/ips?status=ASSIGNED');
  const subnets = (await (await api?.get('/api/subnets'))?.json()) as {
    id: number;
    cidr: string;
  }[];
  const employee = await browser.newContext(options);
  contexts.set('직원', employee);
  const { formToken, categories } = await (
    await employee.request.get('/api/intake/context')
  ).json();
  await new Promise((r) => setTimeout(r, 2_100)); // 자동 접수로 보지 않을 만큼 기다린다.
  const created = await employee.request.post('/api/intake/tickets', {
    headers: { 'x-itoc-client': 'web' },
    data: {
      formToken,
      retryKey: crypto.randomUUID(),
      // 실패한 뒤에는 새 프로세스가 준비를 다시 한다. 같은 이름이면 중복 접수와 횟수 제한에 걸린다.
      name: `홍길동${workerIndex || ''}`,
      departmentName: '회계팀',
      employeeNo: `E${100 + (workerIndex % 90)}`,
      title: '모니터 화면이 깜빡여요',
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
  const intake = (path: string, data: object) =>
    employee.request.post(`/api/intake/ai${path}`, { headers: { 'x-itoc-client': 'web' }, data });
  const { code } = await (await intake('/check-codes', { platform: 'WINDOWS' })).json();
  const checked = await intake('/checks', {
    code,
    programVersion: '1.1.0',
    platform: 'WINDOWS',
    pcName: 'AUDIT-PC',
    items: 'SKILLS PERMISSIONS HOOKS MCP SECRETS DEFENDER DETECTIONS FIREWALL UPDATES STARTUP'
      .split(' ')
      .map((item) => ({
        item,
        reasons: [],
        count: item === 'SKILLS' ? 1 : 0,
      })),
    skills: [{ name: 'sample', hash: 'a'.repeat(64), reasons: ['HAS_SCRIPT'] }],
    windows: {
      antivirus: 'DEFENDER',
      antivirusName: null,
      signatureOn: '2026-01-02',
      detections: [{ name: 'Virus_Sample', on: '2026-01-02' }],
      updatedOn: null,
      startup: [{ name: 'Sample', signature: 'UNSIGNED' }],
    },
  });
  expect(checked.status(), await checked.text()).toBe(200);
  samples = {
    request: (await first('/api/tickets?kind=REQUEST&status=RESOLVED')).id,
    internal: (await first('/api/tickets?kind=INTERNAL')).id,
    laptop: (await first('/api/assets?type=LAPTOP&status=IN_USE')).id,
    switch: (await first('/api/assets?type=SWITCH')).id,
    subnet: subnets.find((s) => s.cidr === ip.subnetCidr)?.id ?? 0,
    address: ip.address,
    ticketNo: (await created.json()).ticketNo,
    check: (await first('/api/ai/checks')).id,
  };
  expect(Object.values(samples).every(Boolean), JSON.stringify(samples)).toBe(true);
});

test.afterAll(async () => {
  for (const context of contexts.values()) await context.close();
});

/** IT팀은 계정에 저장된 설정이, 직원은 브라우저에 저장된 설정이 적용된다. */
async function setPreferences(page: Page, role: Role, prefs: { theme: string; locale: string }) {
  if (role === '직원') {
    await page.evaluate((p) => localStorage.setItem('itoc.preferences', JSON.stringify(p)), prefs);
    return;
  }
  const { csrfToken } = await (await page.request.get('/api/auth/me')).json();
  const res = await page.request.patch('/api/auth/me', {
    headers: { 'x-csrf-token': csrfToken },
    data: prefs,
  });
  expect(res.ok(), '언어·테마 저장').toBe(true);
}

async function visit(page: Page, url: string) {
  await page.goto(url);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForLoadState('networkidle');
}

// ── 감사 ──

test('모든 라우트가 감사 대상에 들어 있다', () => {
  const tree = readFileSync(new URL('apps/web/src/routeTree.gen.ts', ROOT), 'utf8');
  const block = /interface FileRoutesByFullPath \{(.*?)\}/s.exec(tree)?.[1] ?? '';
  const paths = [...block.matchAll(/'(.+?)':/g)].map((m) => m[1]);
  expect(paths.length).toBeGreaterThan(0);
  expect(Object.keys(ROUTES).toSorted()).toEqual(paths.toSorted());
});

test('검출기가 일부러 만든 위반을 모두 찾는다', async ({ baseURL }) => {
  const page = await contexts.get('직원')?.newPage();
  if (!page || !baseURL) throw new Error('준비 실패');
  const heard = listen(page, baseURL);
  await page.route('https://external.invalid/**', (route) => route.abort());
  await visit(page, '/lookup');
  await page.evaluate(async () => {
    const panel = document.querySelector('.hn-panel');
    panel?.insertAdjacentHTML(
      'beforeend',
      `<div style="width:3000px">넓은 상자</div>
       <p>filter.missingKey</p>
       <p>번역되지 않은 문장</p>
       <p style="width:1px;word-break:break-all">세로로깨짐</p>
       <p style="color:#ccc;background:#fff">흐린 글자</p>
       <img src="/brand/atlas-176.png?x" alt=""><img src="data:image/png;base64,AAAA" alt="">
       <img src="https://external.invalid/a.png" alt="">`,
    );
    document
      .querySelector('main')
      ?.insertAdjacentHTML('beforeend', '<div style="width:3000px;height:1px"></div>');
    await fetch('/api/tickets');
  });
  await page.evaluate(`console.error('일부러 낸 오류')`);
  await page.waitForLoadState('networkidle');
  const all = [
    ...heard(),
    ...(await page.evaluate(inspect, { keyRoots: KEY_ROOTS, locale: 'en' })),
    ...(await accessibility(page)),
  ].join('\n');
  for (const kind of [
    '콘솔 오류: 일부러 낸 오류',
    'HTTP 401: GET /api/tickets',
    '외부 요청: https://external.invalid',
    '가로 넘침',
    '카드 밖으로 넘침',
    '번역 키 노출: filter.missingKey',
    '영어 화면의 한국어(글자): 번역되지 않은 문장',
    '세로로 깨진 글자',
    '깨진 이미지: data:image',
    '접근성 color-contrast',
  ])
    expect.soft(all).toContain(kind);
  await page.close();
});

for (const [route, { roles, urls }] of Object.entries(ROUTES))
  for (const role of roles)
    test(`${route} · ${role}`, async ({ baseURL }) => {
      test.setTimeout(300_000);
      const page = await contexts.get(role)?.newPage();
      if (!page || !baseURL) throw new Error('준비 실패');
      const heard = listen(page, baseURL);
      if (role === '직원') await visit(page, '/lookup'); // localStorage를 쓰려면 먼저 열려 있어야 한다.
      const problems = new Map<string, string[]>();
      let visits = 0;
      for (const theme of THEMES)
        for (const locale of LOCALES) {
          await setPreferences(page, role, { theme, locale });
          heard();
          for (const url of urls(samples))
            for (const width of WIDTHS) {
              await page.setViewportSize({ width, height: 900 });
              await visit(page, url);
              visits += 1;
              // 설정이 실제로 적용되지 않았다면 12가지를 본 것이 아니다.
              const html = page.locator('html');
              await expect(html).toHaveAttribute('data-theme', theme);
              await expect(html).toHaveAttribute('lang', locale);
              const found = [
                ...(await page.evaluate(inspect, { keyRoots: KEY_ROOTS, locale })),
                ...(await accessibility(page)),
                ...heard(),
              ];
              for (const problem of found) {
                const where = `${url} ${width} ${theme} ${locale}`;
                problems.set(problem, [...(problems.get(problem) ?? []), where]);
              }
            }
        }
      await page.close();
      mkdirSync(new URL('test-results', ROOT), { recursive: true });
      appendFileSync(
        new URL('test-results/ui-audit.ndjson', ROOT),
        `${JSON.stringify({ route, role, visits, problems: [...problems] })}\n`,
      );
      expect(
        [...problems].map(([p, where]) => `${p} — ${where.length}곳, 예: ${where[0]}`),
      ).toEqual([]);
    });
