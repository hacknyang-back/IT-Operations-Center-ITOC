import { request as httpsRequest } from 'node:https';
import { expect, test } from '@playwright/test';
import { closeEveryone, fillLogin, testCa } from './helpers.ts';

test.afterEach(closeEveryone);

/** 다른 PC인 것처럼 다른 주소에서 nginx에 직접 보낸다. 다른 시나리오의 한도를 쓰지 않는다. */
const from = (localAddress: string, base = '', path = '/', body?: Buffer) =>
  new Promise<number>((resolve, reject) => {
    const { port } = new URL(base);
    const req = httpsRequest({
      host: '127.0.0.1',
      port,
      path,
      localAddress,
      method: body ? 'POST' : 'GET',
      headers: body && { 'content-length': body.length },
      servername: 'localhost',
      ca: testCa(),
    });
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end(body);
  });

test('한 주소에서 한꺼번에 너무 많이 보내면 나머지를 거절하고, 다른 주소는 그대로 쓴다', async ({
  baseURL,
}) => {
  const statuses: number[] = [];
  for (let i = 0; i < 16; i += 1)
    statuses.push(
      ...(await Promise.all(Array.from({ length: 50 }, () => from('127.0.0.2', baseURL)))),
    );
  expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(500);
  expect(statuses.filter((s) => s === 429).length).toBeGreaterThan(0);
  expect(await from('127.0.0.3', baseURL)).toBe(200);
});

test('첨부가 아닌 요청은 5MB까지만 받는다', async ({ baseURL }) => {
  const body = Buffer.alloc(6 * 1024 * 1024);
  expect(await from('127.0.0.3', baseURL, '/api/tickets', body)).toBe(413);
  // 첨부 주소는 nginx를 지나 API까지 간다(로그인하지 않아 거부된다).
  expect(await from('127.0.0.3', baseURL, '/api/tickets/1/attachments', body)).toBe(401);
  expect(
    await from('127.0.0.3', baseURL, '/api/intake/tickets/REQ-2026-00001/attachments', body),
  ).toBe(403);
});

test('nginx가 거절한 까닭도 화면에 알린다', async ({ page }) => {
  await page.goto('/login');
  const html = '<html><body>nginx</body></html>';
  await page.route('**/api/auth/login', (route) => route.fulfill({ status: 429, body: html }));
  await fillLogin(page, 'agent01');
  await expect(page.getByRole('alert')).toContainText('요청이 너무 많습니다');
});
