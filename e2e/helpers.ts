import { type Browser, expect, type Page } from '@playwright/test';

/** itoc_test의 샘플 계정에만 쓰는 비밀번호. 개발·운영 계정과 무관하다. */
export const E2E_PASSWORD = 'e2e-only-password';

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

export async function signIn(browser: Browser, loginId: string) {
  const page = await newPerson(browser);
  await page.goto('/login');
  await fillLogin(page, loginId);
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  return page;
}

/** 제목이 있는 카드 하나 */
export const panel = (page: Page, title: string | RegExp) =>
  page
    .locator('.hn-panel')
    .filter({ has: page.getByRole('heading', { level: 2, name: title }) })
    .first();
