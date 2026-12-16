import { expect, type Page, test } from '@playwright/test';
import { E2E_PASSWORD } from './accounts.ts';

async function login(page: Page, loginId: string, password = E2E_PASSWORD) {
  await page.getByLabel('아이디').fill(loginId);
  await page.getByLabel('비밀번호').fill(password);
  await page.getByRole('button', { name: '로그인' }).click();
}

for (const [loginId, role] of [
  ['emp001', '직원'],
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

    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    await login(page, loginId);
    await expect(page.getByRole('banner')).toContainText(role);
    await page.reload();
    await expect(page.getByRole('heading', { name: /안녕하세요/ })).toBeVisible();

    await page.getByRole('button', { name: '로그아웃' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/login/);
    expect(external).toEqual([]); // 사내망: 외부 요청이 없어야 한다.
  });
}

test('비밀번호가 틀리면 이유를 알리고 화면에 머문다', async ({ page }) => {
  await page.goto('/login');
  await login(page, 'emp001', '틀린 비밀번호');
  await expect(page.getByRole('alert')).toContainText('아이디 또는 비밀번호가 올바르지 않습니다.');
  await expect(page).toHaveURL(/\/login/);
});

test('처음 로그인한 직원은 비밀번호를 바꿔야 계속할 수 있다', async ({ page }) => {
  await page.goto('/login');
  await login(page, 'emp002');
  await expect(page.getByRole('heading', { name: '비밀번호 변경' })).toBeVisible();
  await page.goto('/');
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
  await expect(page.getByRole('heading', { name: /안녕하세요/ })).toBeVisible();
});

test('로그인 뒤 외부 사이트로 보내는 주소는 무시한다', async ({ page, baseURL }) => {
  await page.goto('/login?redirect=//example.com');
  await login(page, 'emp001');
  await expect(page.getByRole('heading', { name: /안녕하세요/ })).toBeVisible();
  expect(new URL(page.url()).origin).toBe(baseURL);
});

test('세션이 끝난 상태에서 로그아웃해도 로그인 화면으로 간다', async ({ page, context }) => {
  await page.goto('/login');
  await login(page, 'emp001');
  await expect(page.getByRole('heading', { name: /안녕하세요/ })).toBeVisible();
  await context.clearCookies();
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page).toHaveURL(/\/login/);
});

test('서버 장애를 알리고 다시 시도하면 복구된다', async ({ page }) => {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 502, body: 'Bad Gateway' }),
  );
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('서버에 연결할 수 없습니다.');
  await page.unroute('**/api/auth/me');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page).toHaveURL(/\/login/);
});
