// 계정 관리와 감사 로그(기능 6)
import { expect, test } from '@playwright/test';
import { closeEveryone, fillLogin, newPerson, signIn } from './helpers.ts';

test.afterEach(closeEveryone);

test('관리자가 만든 계정으로 로그인하고, 비활성화하면 막히며, 모두 감사 로그에 남는다', async ({
  browser,
}) => {
  const admin = await signIn(browser, 'admin');
  await admin.getByRole('link', { name: '계정 관리' }).click();
  const dialog = admin.getByRole('dialog').filter({ visible: true });
  const row = admin.getByRole('row').filter({ hasText: 'e2e-new' });

  await admin.getByRole('button', { name: '계정 등록' }).click();
  await dialog.getByLabel('아이디').fill('e2e-new');
  await dialog.getByRole('textbox', { name: '이름', exact: true }).fill('정새롬');
  await dialog.getByLabel('직원 대장').fill('E150');
  await dialog.getByRole('listitem').getByRole('button').first().click();
  await dialog.getByRole('button', { name: '계정 등록' }).click();
  const first = await dialog.getByTestId('temp-password').innerText();
  await dialog.getByRole('button', { name: '닫기' }).click();
  await expect(row).toContainText('(E150)');
  await expect(row).toContainText('비밀번호 변경 필요');

  // 초기화하면 처음 받은 임시 비밀번호는 쓸 수 없다.
  await row.getByRole('button', { name: '비밀번호 초기화' }).click();
  await dialog.getByRole('button', { name: '임시 비밀번호 만들기' }).click();
  const second = await dialog.getByTestId('temp-password').innerText();
  await dialog.getByRole('button', { name: '닫기' }).click();
  const person = await newPerson(browser);
  await person.goto('/login');
  await fillLogin(person, 'e2e-new', first);
  await expect(person.getByRole('alert')).toContainText('올바르지 않습니다');
  await fillLogin(person, 'e2e-new', second);
  await expect(person.getByRole('heading', { name: '비밀번호 변경' })).toBeVisible();

  await row.getByRole('button', { name: '계정 수정' }).click();
  await dialog.getByLabel('이 계정을 사용합니다').uncheck();
  await expect(dialog.getByRole('status')).toContainText('바로 끊깁니다');
  await dialog.getByRole('button', { name: '저장' }).click();
  await expect(row).toContainText('사용 안 함');
  await person.reload();
  await expect(person).toHaveURL(/\/login/);

  await admin.getByRole('link', { name: '감사 로그' }).click();
  const logs = admin.getByRole('row').filter({ hasText: '정새롬' });
  await logs.first().getByRole('link', { name: '정새롬' }).click();
  await expect(admin).toHaveURL(/entityId=/);
  await expect(logs.filter({ hasText: '계정 등록' })).toHaveCount(1);
  await expect(logs.filter({ hasText: '비밀번호 초기화' })).toHaveCount(1);
  const update = logs.filter({ hasText: '계정 수정' });
  await update.getByText('항목 1개').click();
  await expect(update.getByText('사용 여부: 예 → 아니요')).toBeVisible();
  await expect(admin.locator('main')).not.toContainText(second);
});

test('맡은 업무 수에서 같은 건수의 요청 목록이 열린다', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  await admin.goto('/users');
  const link = admin.getByRole('link', { name: /미완료 \d+건/ }).first();
  const count = /\d+/.exec(await link.innerText())?.[0];
  await link.click();
  await expect(admin.getByText(`전체 ${count}건 중`)).toBeVisible();
});

test('권한이 없으면 메뉴도 화면도 없다', async ({ browser }) => {
  const lead = await signIn(browser, 'lead');
  await expect(lead.getByRole('link', { name: '감사 로그' })).toBeVisible();
  await expect(lead.getByRole('link', { name: '계정 관리' })).toHaveCount(0);
  await lead.goto('/users');
  await expect(lead.getByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeVisible();
  const agent = await signIn(browser, 'agent01');
  await expect(agent.getByRole('link', { name: '감사 로그' })).toHaveCount(0);
  await agent.goto('/audit');
  await expect(agent.getByRole('heading', { name: '페이지를 찾을 수 없습니다' })).toBeVisible();
});
