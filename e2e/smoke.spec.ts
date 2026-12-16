import { expect, test } from '@playwright/test';

test('첫 화면이 실제 DB 상태를 보여주고 외부로 요청하지 않는다', async ({ page, baseURL }) => {
  const external: string[] = [];
  const errors: string[] = [];
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.protocol.startsWith('http') && url.origin !== baseURL) external.push(req.url());
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });

  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'IT Operations Center' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('서버와 데이터베이스가 정상입니다.');
  await page.evaluate(() => document.fonts.ready);

  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test('API 장애 시 오류를 알리고 다시 시도하면 복구된다', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill({ status: 502, body: 'Bad Gateway' }));
  await page.goto('/');
  await expect(page.getByRole('status')).toContainText('서버에 연결할 수 없습니다.');

  await page.unroute('**/api/health');
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('status')).toContainText('정상입니다.');
});
