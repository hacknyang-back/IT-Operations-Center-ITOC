// Security & Trust: 로그인 전 요약(/trust)과 IT팀 상세(/security)
import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { closeEveryone, signIn } from './helpers.ts';

test.afterEach(closeEveryone);

const report = JSON.parse(
  readFileSync(new URL('../apps/web/public/security-trust.json', import.meta.url), 'utf8'),
) as { checks: { id: string; name: { ko: string } }[]; codeCommit: string };

/** 점검한 코드만 바꾼 결과 파일을 돌려준다. */
const checkedAt = (page: Page, codeCommit: string) =>
  page.route('**/security-trust.json', (route) =>
    route.fulfill({ json: { ...report, codeCommit } }),
  );

test('로그인하지 않아도 요약을 보고, 실행 중인 코드가 점검한 코드와 다를 때만 경고한다', async ({
  page,
}) => {
  const { codeCommit } = (await (await page.request.get('/api/health')).json()) as {
    codeCommit: string;
  };
  expect(codeCommit).toMatch(/^[0-9a-f]{7}$/);
  const warning = page.getByRole('alert').filter({ hasText: '빌드 불일치' });

  await checkedAt(page, codeCommit);
  await page.goto('/');
  await page.getByRole('link', { name: '보안 검증' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '보안 검증' })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(report.checks.length + 1);
  await expect(page.locator('footer code')).toBeVisible(); // 서버 커밋을 받은 뒤에 판단한다.
  await expect(warning).toBeHidden();

  await checkedAt(page, '0000000');
  await page.goto('/trust'); // 주소로 바로 열어도(새로고침) 같은 화면이다.
  await expect(warning).toContainText(codeCommit);
  await expect(warning).toContainText('0000000');
});

test('팀장은 근거와 남은 위험까지 보고, 담당자에게는 메뉴도 화면도 없다', async ({ browser }) => {
  const lead = await signIn(browser, 'lead');
  await lead.getByRole('link', { name: '보안 검증' }).click();
  for (const title of [
    '분야별 점검',
    '고친 보안 문제',
    '알고 받아들인 위험',
    '아직 검증하지 않은 것',
  ])
    await expect(lead.getByRole('heading', { level: 2, name: title })).toBeVisible();
  for (const check of report.checks)
    await expect(lead.getByRole('heading', { level: 3, name: check.name.ko })).toBeVisible();

  const agent = await signIn(browser, 'agent01');
  await expect(agent.getByRole('link', { name: '보안 검증' })).toHaveCount(0);
  await agent.goto('/security');
  await expect(agent.getByText('페이지를 찾을 수 없습니다.')).toBeVisible();
});
