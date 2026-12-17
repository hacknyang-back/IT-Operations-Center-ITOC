import { expect, type Page, test } from '@playwright/test';
import { closeEveryone, newPerson, signIn } from './helpers.ts';

test.afterEach(closeEveryone);

const MODES = [
  ['ember', 'light'],
  ['ember', 'dark'],
  ['classic', 'light'],
  ['classic', 'dark'],
] as const;

async function expectMode(page: Page, design: string, theme: string) {
  await expect(page.locator('html')).toHaveAttribute('data-design', design);
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('IT팀은 화면 4모드를 바꿔도 입력이 남고, 새로고침해도 유지된다', async ({ browser }) => {
  const page = await signIn(browser, 'agent01');
  await page.getByRole('link', { name: '업무 등록' }).click();
  await page.getByLabel('제목').fill('작성 중인 업무');

  for (const [design, theme] of MODES) {
    await page.getByRole('button', { name: '화면 모드' }).click();
    const picker = page.getByRole('dialog', { name: '화면 모드' });
    await picker.getByRole('button', { name: design === 'ember' ? 'Ember' : '클래식' }).click();
    await picker.getByRole('button', { name: theme === 'dark' ? '다크' : '라이트' }).click();
    await page.keyboard.press('Escape');
    await expectMode(page, design, theme);
    await expect(page.getByLabel('제목')).toHaveValue('작성 중인 업무');
  }
  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('link', { name: 'Register work' })).toBeVisible();
  await expect(page.getByLabel('Title')).toHaveValue('작성 중인 업무');
  await expect(page.getByRole('button', { name: 'English' })).toBeFocused();
  await page.getByRole('button', { name: '한국어' }).click();

  await page.reload();
  await expectMode(page, 'classic', 'dark');
  // 밝기는 계정에 저장되어 다른 브라우저에서도 같고, 레이아웃은 브라우저마다 고른다.
  const other = await signIn(browser, 'agent01');
  await expectMode(other, 'ember', 'dark');
});

test('메뉴로 이동해도 화면을 새로 읽지 않고, 직원 접수 화면만 새 탭으로 연다', async ({
  browser,
}) => {
  const page = await signIn(browser, 'lead');
  await page.evaluate(() => Object.assign(window, { sameDocument: true }));
  await page.getByRole('link', { name: '장비 대장' }).click();
  await expect(page.getByRole('heading', { level: 1, name: '장비 대장' })).toBeVisible();
  expect(await page.evaluate(() => 'sameDocument' in window)).toBe(true);
  await expect(page.locator('.hn-nsec.current')).toHaveText(/장비 대장/);

  const popup = page.context().waitForEvent('page');
  await page.getByRole('link', { name: '직원 접수 화면' }).click();
  await expect(
    (await popup).getByRole('heading', { level: 1, name: 'IT 지원 요청' }),
  ).toBeVisible();
  await expect(page).toHaveURL(/\/assets/);
});

test('요청번호는 두 레이아웃 모두에서 보인다', async ({ browser }) => {
  const page = await signIn(browser, 'lead');
  await page.goto('/tickets');
  await page.locator('tbody a').first().click();
  for (const design of ['Ember', '클래식']) {
    await page.getByRole('button', { name: '화면 모드' }).click();
    await page.getByRole('dialog').getByRole('button', { name: design }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.hn-eyebrow')).toContainText(/(REQ|TSK)-\d{4}-\d+/);
    await expect(page.locator('.hn-eyebrow')).toBeVisible();
  }
});

test('직원 화면도 로그인 없이 4모드를 고르고 기억한다', async ({ browser }) => {
  const page = await newPerson(browser);
  await page.goto('/');
  await page.getByLabel('이름').fill('홍길동');
  for (const [design, theme] of MODES) {
    await page.getByRole('button', { name: design === 'ember' ? 'Ember' : '클래식' }).click();
    const toggle = page.getByRole('button', {
      name: theme === 'dark' ? '다크 모드로 전환' : '라이트 모드로 전환',
    });
    if (await toggle.isVisible()) await toggle.click();
    await expectMode(page, design, theme);
    await expect(page.getByLabel('이름')).toHaveValue('홍길동');
  }
  await page.reload();
  await expectMode(page, 'classic', 'dark');
});
