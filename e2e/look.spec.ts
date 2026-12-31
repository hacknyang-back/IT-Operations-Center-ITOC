import { expect, type Page, test } from '@playwright/test';
import { closeEveryone, newPerson, signIn } from './helpers.ts';

test.afterEach(closeEveryone);

/** 아레나는 Ember, 한 화면은 클래식 위에 파일 하나를 더 얹는다. */
const DESIGNS = {
  ember: { name: 'Ember', layout: 'ember', skin: null },
  arena: { name: '아레나', layout: 'ember', skin: 'arena' },
  dense: { name: '한 화면', layout: 'classic', skin: 'dense' },
  classic: { name: '클래식', layout: 'classic', skin: null },
} as const;
type Design = keyof typeof DESIGNS;
const MODES = (Object.keys(DESIGNS) as Design[]).flatMap((design) => [
  [design, 'light'] as const,
  [design, 'dark'] as const,
]);

async function expectMode(page: Page, design: Design, theme: string) {
  const { layout, skin } = DESIGNS[design];
  await expect(page.locator('html')).toHaveAttribute('data-design', layout);
  if (skin) await expect(page.locator('html')).toHaveAttribute('data-skin', skin);
  else await expect(page.locator('html')).not.toHaveAttribute('data-skin');
  await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
}

test('IT팀은 화면 8모드를 바꿔도 입력이 남고, 새로고침해도 유지된다', async ({ browser }) => {
  const page = await signIn(browser, 'agent01');
  await page.getByRole('link', { name: '업무 등록' }).click();
  await page.getByLabel('제목').fill('작성 중인 업무');

  for (const [design, theme] of MODES) {
    await page.getByRole('button', { name: '화면 모드' }).click();
    const picker = page.getByRole('dialog', { name: '화면 모드' });
    await picker.getByRole('button', { name: DESIGNS[design].name }).click();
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

test('요청번호는 네 디자인 모두에서 보인다', async ({ browser }) => {
  const page = await signIn(browser, 'lead');
  await page.goto('/tickets');
  await page.locator('tbody a').first().click();
  for (const { name } of Object.values(DESIGNS)) {
    await page.getByRole('button', { name: '화면 모드' }).click();
    await page.getByRole('dialog').getByRole('button', { name }).click();
    await page.keyboard.press('Escape');
    await expect(page.locator('.hn-eyebrow')).toContainText(/(REQ|TSK)-\d{4}-\d+/);
    await expect(page.locator('.hn-eyebrow')).toBeVisible();
  }
});

test('직원 화면도 로그인 없이 8모드를 고르고 기억한다', async ({ browser }) => {
  const page = await newPerson(browser);
  await page.goto('/');
  await page.getByLabel('이름').fill('홍길동');
  for (const [design, theme] of MODES) {
    await page.getByRole('button', { name: DESIGNS[design].name }).click();
    const toggle = page.getByRole('button', {
      name: theme === 'dark' ? '다크 모드로 전환' : '라이트 모드로 전환',
    });
    if (await toggle.isVisible()) await toggle.click();
    await expectMode(page, design, theme);
    await expect(page.getByLabel('이름')).toHaveValue('홍길동');
  }
  await page.reload();
  await expectMode(page, 'classic', 'dark');

  // 파일을 따로 받는 디자인도 새로고침한 첫 화면부터 그대로다.
  await page.getByRole('button', { name: '한 화면' }).click();
  await expectMode(page, 'dense', 'dark');
  await page.reload();
  await expectMode(page, 'dense', 'dark');
});

test('디자인 파일을 받지 못하면 쓰던 디자인이 남고 까닭을 알린다', async ({ browser }) => {
  const page = await newPerson(browser);
  await page.route('**/hn/skins/arena.css', (route) => route.abort());
  await page.goto('/');
  await page.getByRole('button', { name: '아레나' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectMode(page, 'ember', 'light');
});

test('휴대폰에서 키보드 없이 검색 적용, 조건 보존과 검색어 지우기', async ({ browser }) => {
  const page = await signIn(browser, 'lead');
  await page.setViewportSize({ width: 360, height: 740 });
  const paths = ['/tickets?status=OPEN', '/assets', '/network/ips', '/employees'];
  for (const [i, design] of Object.keys(DESIGNS).entries()) {
    await page.evaluate((value) => localStorage.setItem('itoc.design', value), design);
    await page.goto(paths[i] ?? '/tickets');
    await expectMode(page, design as Design, 'light');
    const input = page.getByRole('searchbox', { name: /검색/ });
    const button = page.getByRole('button', { name: '검색', exact: true });
    await input.fill('장비_확인%');
    await input.blur();
    await button.click();
    await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('장비_확인%');
    if (i === 0) expect(new URL(page.url()).searchParams.get('status')).toBe('OPEN');
    await page.reload();
    await expect(input).toHaveValue('장비_확인%');
    expect(
      await page.locator('.hn-main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await input.clear();
    await input.press('Enter');
    await expect.poll(() => new URL(page.url()).searchParams.has('q')).toBe(false);
  }
});
