import { expect, test } from '@playwright/test';
import { closeEveryone, E2E_PASSWORD, fillLogin, holdReplies, refocus, signIn } from './helpers.ts';

test.afterEach(closeEveryone);

for (const [loginId, role] of [
  ['agent01', 'IT 담당자'],
  ['lead', 'IT 팀장'],
  ['admin', 'IT 관리자'],
] as const) {
  test(`${role}(${loginId})로 로그인하고 로그아웃한다`, async ({ page, baseURL }) => {
    const external: string[] = [];
    page.on('request', (req) => {
      const url = new URL(req.url());
      if (url.protocol.startsWith('http') && url.origin !== baseURL) external.push(req.url());
    });
    await page.goto('/reports');
    await expect(page).toHaveURL(/\/login\?redirect=/);
    await fillLogin(page, loginId);
    // 로그인 전에 열려던 화면으로 돌아간다.
    await expect(page.getByRole('heading', { level: 1, name: '보고서' })).toBeVisible();
    await expect(page.getByRole('complementary')).toContainText(role);
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: '보고서' })).toBeVisible();

    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
    expect(external).toEqual([]); // 사내망: 외부 요청이 없어야 한다.
  });
}

test('비밀번호가 틀리면 이유를 알리고 화면에 머문다', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, 'lead', '틀린 비밀번호');
  await expect(page.getByRole('alert')).toContainText('아이디 또는 비밀번호가 올바르지 않습니다.');
  await expect(page).toHaveURL(/\/login/);
});

test('처음 로그인한 담당자는 비밀번호를 바꿔야 계속할 수 있다', async ({ page }) => {
  await page.goto('/login');
  await fillLogin(page, 'agent04');
  await expect(page.getByRole('heading', { name: '비밀번호 변경' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/change-password/);

  const fill = async (confirm: string) => {
    await page.getByLabel('현재 비밀번호').fill(E2E_PASSWORD);
    await page.getByLabel('새 비밀번호 (10자 이상)').fill('changed-password');
    await page.getByLabel('새 비밀번호 확인').fill(confirm);
    await page.getByRole('button', { name: '비밀번호 변경' }).click();
  };
  await fill('different-password');
  await expect(page.getByRole('alert')).toContainText('서로 다릅니다');
  await fill('changed-password');
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
});

test('로그인 뒤 외부 사이트로 보내는 주소는 무시한다', async ({ page, baseURL }) => {
  await page.goto('/login?redirect=//example.com');
  await fillLogin(page, 'lead');
  await expect(page.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  expect(new URL(page.url()).origin).toBe(baseURL);
});

test('세션이 끝난 상태에서 로그아웃해도 로그인 화면으로 간다', async ({ browser }) => {
  const page = await signIn(browser, 'lead');
  await page.context().clearCookies();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page).toHaveURL(/\/login/);
});

test('로그인이 끝난 자리에서 다른 사람이 로그인하면 앞서 보던 내용은 남아 있지 않다', async ({
  browser,
}) => {
  const page = await signIn(browser, 'lead');
  await page.goto('/tickets?status=IN_PROGRESS');
  const link = page.locator('tbody a').first();
  const title = await link.innerText();
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  const path = new URL(page.url()).pathname;
  await page.context().clearCookies();
  await refocus(page);
  await expect(page).toHaveURL(/\/login/);

  await holdReplies(page, `**/api${path}`);
  await fillLogin(page, 'agent02');
  await expect(page).toHaveURL(new RegExp(`${path}$`));
  await expect(page.getByText('담당자 B').first()).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: title })).toHaveCount(0);
});

test('보고 있던 요청을 더 볼 수 없게 되면 내용을 화면에서 치운다', async ({ browser }) => {
  const page = await signIn(browser, 'agent01');
  await page.goto('/tickets?status=IN_PROGRESS');
  const link = page.locator('tbody a').first();
  const details = page.getByRole('heading', { level: 1, name: await link.innerText() });
  await link.click();
  await expect(details).toBeVisible();
  await page.route(`**/api${new URL(page.url()).pathname}`, (route) =>
    route.fulfill({ status: 404, json: { error: { code: 'NOT_FOUND', message: '' } } }),
  );
  await refocus(page);
  await expect(page.getByRole('alert')).toContainText('찾을 수 없습니다');
  await expect(details).toHaveCount(0);
});

test('서버 장애를 알리고 다시 시도하면 복구된다', async ({ page }) => {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 502, body: 'Bad Gateway' }),
  );
  await page.goto('/dashboard');
  await expect(page.getByRole('alert')).toContainText('서버에 연결할 수 없습니다.');
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page).toHaveURL(/\/login/);
});
