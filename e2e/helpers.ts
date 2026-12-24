import { readFileSync } from 'node:fs';
import { type Browser, type BrowserContext, expect, type Page } from '@playwright/test';

/** itoc_test의 샘플 계정에만 쓰는 비밀번호. 개발·운영 계정과 무관하다. */
export const E2E_PASSWORD = 'e2e-only-password';

/**
 * 실시간 연결(SSE)로 바로 바뀌는지 보는 시험. ZAP 프록시는 이 연결의 내용을 전달하지 않고 바로 끊으므로
 * 보안 점검 04에서는 빼고 pnpm test:e2e로만 확인한다. 여기서 쓰는 API는 scripts/security/zap.ts가 따로 부른다.
 */
export const LIVE = { tag: '@live' };

/** 시험용 nginx의 사내 CA (scripts/preview-nginx.sh가 만든다) */
export const testCa = () =>
  readFileSync(new URL('../.data/preview/opt/itoc/itoc-ca.crt', import.meta.url));

export async function fillLogin(page: Page, loginId: string, password = E2E_PASSWORD) {
  await page.getByLabel('아이디').fill(loginId);
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button', { name: '로그인' }).click();
}

/** 다른 사람의 브라우저(쿠키 없음)를 연다. */
export const newPerson = async (browser: Browser) => (await browser.newContext()).newPage();

/** 열어 둔 창이 다음 테스트까지 남아 서버를 계속 부르지 않게 한다. */
export async function closeEveryone({ browser }: { browser: Browser }) {
  for (const context of browser.contexts()) await context.close();
}

/** 한 번 로그인한 세션. 로그인은 IP당 1분에 30번까지라, 테스트마다 다시 로그인하면 뒤쪽이 막힌다. */
const sessions = new Map<string, Awaited<ReturnType<BrowserContext['storageState']>>>();

/** 로그인한 사람의 새 브라우저. 로그인 화면 자체는 auth.spec.ts가 fillLogin으로 확인한다. */
export async function signIn(browser: Browser, loginId: string) {
  const context = await browser.newContext({ storageState: sessions.get(loginId) });
  const page = await context.newPage();
  await page.goto('/login'); // 세션이 살아 있으면 대시보드로 넘어간다.
  const dashboard = page.getByRole('heading', { level: 1, name: '대시보드' });
  const form = page.getByLabel('아이디');
  await expect(dashboard.or(form)).toBeVisible();
  if (await form.isVisible()) await fillLogin(page, loginId);
  await expect(dashboard).toBeVisible();
  sessions.set(loginId, await context.storageState());
  return page;
}

/** 다른 창에 다녀온 것처럼 해서 보고 있던 내용을 서버에 다시 묻게 한다. */
export const refocus = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));

/** 서버 답이 오지 않게 붙잡는다. 화면에 남은 것은 모두 브라우저가 기억하던 것이다. */
export const holdReplies = (page: Page, url: string) => page.route(url, () => undefined);

/** 제목이 있는 카드 하나 */
export const panel = (page: Page, title: string | RegExp) =>
  page
    .locator('.hn-panel')
    .filter({ has: page.getByRole('heading', { level: 2, name: title }) })
    .first();
