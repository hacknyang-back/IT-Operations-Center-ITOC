// AI 보안: 한 번만 보이는 토큰 창, 승인한 스킬의 판정, 매뉴얼의 전화번호
import { AI_CHECK_ITEMS, WINDOWS_CHECK_ITEMS } from '../packages/shared/index.ts';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { closeEveryone, newPerson, panel, refocus, signIn } from './helpers.ts';

test.setTimeout(90_000);
test.use({ actionTimeout: 10_000 });
test.afterEach(closeEveryone);

/** 화면 안에서 "문지기 PC"로 옮겨 PC를 등록하고, 토큰이 나온 창을 연 채로 둔다. */
async function register(page: Page, name: string) {
  await page.goto('/ai-security?view=blocks');
  await page.locator('a[href*="view=devices"]').first().click();
  await page.getByRole('button', { name: 'PC 등록' }).click();
  const dialog = page.getByRole('dialog').filter({ visible: true });
  await dialog.getByLabel('PC 이름').fill(name);
  await dialog.getByRole('button', { name: 'PC 등록' }).click();
  const token = dialog.getByTestId('device-token');
  await expect(token).toBeVisible();
  const value = await token.inputValue();
  /** 같은 토큰이 그대로 보인다. 실패해도 토큰이 시험 기록에 남지 않게 값은 비교 결과로만 본다. */
  const still = async () => {
    await page.waitForTimeout(500);
    await expect(token).toBeVisible();
    expect((await token.inputValue()) === value, '토큰이 그대로인가').toBe(true);
  };
  return { dialog, token, value, still };
}

test('PC 토큰 창은 "복사했습니다"를 눌러야만 닫힌다', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  const { dialog, token, still } = await register(admin, 'e2e-token');

  await expect(dialog.getByRole('button', { name: '닫기' })).toHaveCount(0);
  for (let n = 0; n < 3; n += 1) await admin.keyboard.press('Escape');
  await still();
  await admin.mouse.click(5, 5);
  await still();
  await refocus(admin);
  await still();
  await admin.evaluate(() => history.back());
  await still();
  // 새로 고치면 브라우저가 먼저 묻는다. 머무르면 토큰이 그대로 있다.
  const asked = admin.waitForEvent('dialog');
  void admin.evaluate(() => setTimeout(() => location.reload(), 0));
  const question = await asked;
  expect(question.type()).toBe('beforeunload');
  await question.dismiss();
  await still();

  await dialog.getByRole('button', { name: '복사했습니다' }).click();
  await expect(token).toHaveCount(0);
  // 다시 열면 앞의 토큰이 아니라 빈 칸이 나온다. 아직 보여 준 것이 없으니 Esc로 닫힌다.
  await admin.getByRole('button', { name: 'PC 등록' }).click();
  await expect(dialog.getByLabel('PC 이름')).toHaveValue('');
  await admin.keyboard.press('Escape');
  await expect(admin.getByRole('dialog').filter({ visible: true })).toHaveCount(0);
});

const HASH = 'e2'.repeat(32);
const CHANGED = 'e3'.repeat(32);
const headers = { 'x-itoc-client': 'web' };

/** 점검 프로그램이 하는 대로 코드를 받아 결과를 보낸다. */
async function sendCheck(request: APIRequestContext, hash: string) {
  const issued = await request.post('/api/intake/ai/check-codes', {
    headers,
    data: { platform: 'WINDOWS' },
  });
  const { code } = await issued.json();
  const sent = await request.post('/api/intake/ai/checks', {
    headers,
    data: {
      code,
      programVersion: '1.3.0',
      platform: 'WINDOWS',
      pcName: 'E2E-AI',
      items: [...AI_CHECK_ITEMS, ...WINDOWS_CHECK_ITEMS].map((item) => ({
        item,
        reasons: [],
        count: item === 'SKILLS' ? 1 : 0,
      })),
      skills: [{ name: 'e2e-skill', hash, reasons: ['READS_SECRETS'] }],
      windows: {
        antivirus: 'OTHER',
        antivirusName: 'x',
        signatureOn: null,
        detections: [],
        updatedOn: new Date().toISOString().slice(0, 10),
        startup: [],
      },
    },
  });
  expect(sent.status(), await sent.text()).toBe(200);
}

test('승인한 스킬은 걸린 곳이 있어도 "승인됨"이고, 바뀌면 다시 위험이다', async ({
  browser,
  request,
}) => {
  const admin = await signIn(browser, 'admin');
  const { dialog, value } = await register(admin, 'e2e-approve');
  await dialog.getByRole('button', { name: '복사했습니다' }).click();
  const asked = await request.post('/api/ai-guard/skill-requests', {
    headers: { authorization: `Bearer ${value}` },
    data: { name: 'e2e-skill', hash: HASH, fileCount: 1, reasons: ['READS_SECRETS'], note: null },
  });
  expect(asked.ok(), await asked.text()).toBe(true);

  /** 방금 보낸 결과를 열고 스킬의 줄을 돌려준다. */
  const open = async () => {
    await admin.goto('/ai-security?view=results');
    await admin
      .getByRole('row')
      .filter({ hasText: 'E2E-AI' })
      .first()
      .getByRole('link')
      .first()
      .click();
    return admin.getByRole('row').filter({ hasText: 'e2e-skill' });
  };
  await sendCheck(request, HASH);
  await expect(await open()).toContainText('위험');

  await admin.goto('/ai-security?view=skills');
  await admin
    .getByRole('row')
    .filter({ hasText: 'e2e-skill' })
    .getByRole('button', { name: '결정하기' })
    .click();
  await expect(dialog).toContainText('위험한 까닭이 있습니다');
  await dialog.getByLabel('결정한 까닭').fill('걸린 줄은 읽지 말라는 목록이었다');
  await dialog.getByRole('button', { name: '승인', exact: true }).click();
  await expect(admin.getByRole('row').filter({ hasText: 'e2e-skill' })).toContainText('승인');

  await sendCheck(request, HASH);
  const approved = await open();
  await expect(approved).toContainText('승인됨');
  await expect(approved).toContainText('비밀번호·열쇠 파일이 있는 곳을 읽으려 함'); // 까닭은 숨기지 않는다.
  await expect(admin.getByText('본 곳에서 위험한 것을 찾지 못했습니다')).toBeVisible();

  await sendCheck(request, CHANGED);
  const changed = await open();
  await expect(changed).toContainText('위험');
  await expect(changed).not.toContainText('승인됨');
});

test('매뉴얼은 계정 관리에 적은 전화번호를 보이고, 없으면 등록되지 않았다고 한다', async ({
  browser,
}) => {
  const staff = await newPerson(browser);
  const how = panel(staff, '4. 이미 했다면');
  await staff.goto('/ai/manual');
  await expect(how).toContainText('IT팀 전화번호가 아직 등록되지 않았습니다.');

  const admin = await signIn(browser, 'admin');
  await admin.goto('/users');
  const setting = panel(admin, '사고 때 걸 전화');
  const save = async (number: string) => {
    await setting.getByLabel('전화번호').fill(number);
    await setting.getByRole('button', { name: '저장' }).click();
    await expect(setting.getByRole('button', { name: '저장' })).toBeDisabled();
    await staff.reload();
  };
  await save('시험 번호 0000');
  await expect(how).toContainText('시험 번호 0000');
  await expect(how).not.toContainText('등록되지 않았습니다');
  // 다시 비우면 앞의 번호가 남지 않는다.
  await save('');
  await expect(how).toContainText('IT팀 전화번호가 아직 등록되지 않았습니다.');
});
