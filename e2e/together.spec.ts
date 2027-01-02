// 두 사람이 같은 것을 함께 열어 둔 상황. 남이 바꾼 내용을 모르고 덮어쓰지 않아야 한다.
import { type Browser, expect, type Page, test } from '@playwright/test';
import { closeEveryone, fillLogin, newPerson, panel, signIn, LIVE } from './helpers.ts';

test.setTimeout(60_000);
test.use({ actionTimeout: 10_000 });
test.afterEach(closeEveryone);

const CHANGED = '다른 사람이 이 내용을 바꿨습니다';
const dialogOf = (page: Page) => page.getByRole('dialog').filter({ visible: true });

/** 창을 옮겼다가 돌아온 것처럼 화면을 최신 내용으로 다시 받게 한다. */
const refocus = (page: Page) =>
  page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));

/** 실시간 연결이 막힌 곳. 바뀐 것을 듣지 못해도 서버의 거부만으로 지켜져야 한다. */
const withoutLive = (page: Page) => page.context().route('**/api/events', (r) => r.abort());

/** 대장은 관리자만 고친다. 두 PC에 앉은 관리자로 본다. */
const two = async (browser: Browser) =>
  [await signIn(browser, 'admin'), await signIn(browser, 'admin')] as const;

test('장비를 함께 고치면 늦게 저장한 사람에게 알리고, 다시 눌러도 덮어쓰지 않는다', async ({
  browser,
}) => {
  const [a, b] = await two(browser);
  await a.goto('/assets');
  await a.locator('tbody a').first().click();
  await a.getByRole('button', { name: '정보 수정' }).click();
  await b.goto(a.url());
  await b.getByRole('button', { name: '정보 수정' }).click();

  await a.getByLabel('비고').fill('먼저 저장한 비고');
  await a.getByRole('button', { name: '저장', exact: true }).click();
  await expect(a.getByText('먼저 저장한 비고').first()).toBeVisible();

  await b.getByLabel('비고').fill('늦게 저장한 비고');
  const save = b.getByRole('button', { name: '저장', exact: true });
  await save.click();
  await expect(b.getByRole('alert')).toContainText('다른 사용자가 먼저 수정했습니다');
  await expect(b.getByText(CHANGED)).toBeVisible();
  // 입력한 내용은 남아 있고, 확인하지 않고 다시 눌러도 거부한다.
  await expect(b.getByLabel('비고')).toHaveValue('늦게 저장한 비고');
  await save.click();
  await expect(b.getByRole('alert')).toContainText('다른 사용자가 먼저 수정했습니다');

  await b.getByRole('button', { name: '최신 내용 불러오기' }).click();
  await expect(b.getByLabel('비고')).toHaveValue('먼저 저장한 비고');
  await expect(b.getByRole('alert')).toHaveCount(0);
  await b.getByLabel('비고').fill('확인하고 저장한 비고');
  await save.click();
  await expect(save).toHaveCount(0);
  await expect(b.getByText('확인하고 저장한 비고').first()).toBeVisible();

  // 폐기를 고르는 사이에 지급되면, 다른 상태로 바꿔 저장하지 않고 다시 고르게 한다.
  await refocus(a);
  await panel(b, '지급·상태').getByRole('button', { name: '상태 변경' }).click();
  await dialogOf(b).getByLabel('상태').selectOption('RETIRED');
  await panel(a, '지급·상태').getByRole('button', { name: '지급', exact: true }).click();
  await dialogOf(a).getByLabel('지급받을 직원').fill('E031');
  await dialogOf(a).getByRole('button', { name: /E031/ }).click();
  await dialogOf(a).getByRole('button', { name: '지급', exact: true }).click();
  await expect(panel(a, '지급·상태').getByText('에게 지급됨')).toBeVisible();
  await refocus(b);
  await dialogOf(b).getByRole('button', { name: '확인하고 계속' }).click();
  await expect(dialogOf(b).getByLabel('상태')).toHaveValue('');
  await dialogOf(b).getByRole('button', { name: '상태 변경' }).click();
  await expect(dialogOf(b)).toBeVisible();
  await expect(b.locator('.hn-badge').getByText('수리')).toHaveCount(0);
});

test('IP를 고치는 동안 다른 사람이 바꾸거나 반납해도 입력이 사라지지 않는다', async ({
  browser,
}) => {
  const [a, b] = await two(browser);
  await a.goto('/network');
  await a.locator('tbody a').first().click();
  await panel(a, '빈 IP 추천').getByRole('link').first().click();
  await expect(dialogOf(a)).toBeVisible();
  await b.goto(a.url());

  // 같은 빈 주소를 둘이 등록한다.
  await dialogOf(b).getByLabel('용도').fill('나중에 등록');
  await dialogOf(a).getByLabel('용도').fill('먼저 등록');
  await dialogOf(a).getByRole('button', { name: '할당·예약' }).click();
  await expect(dialogOf(a).getByRole('button', { name: '정보 수정' })).toBeVisible();
  await refocus(b);
  await expect(dialogOf(b).getByText('먼저 등록했습니다')).toBeVisible();
  await expect(dialogOf(b).getByLabel('용도')).toHaveValue('나중에 등록');
  await dialogOf(b).getByRole('button', { name: '최신 내용 불러오기' }).click();
  await expect(dialogOf(b).getByText('먼저 등록', { exact: true }).first()).toBeVisible();

  // 한 명이 고치는 동안 다른 한 명이 저장한다.
  await dialogOf(b).getByRole('button', { name: '정보 수정' }).click();
  await dialogOf(b).getByLabel('용도').fill('고치는 중');
  await dialogOf(a).getByRole('button', { name: '정보 수정' }).click();
  await dialogOf(a).getByLabel('용도').fill('먼저 고침');
  await dialogOf(a).getByRole('button', { name: '저장' }).click();
  await expect(dialogOf(a).getByRole('button', { name: '정보 수정' })).toBeVisible();
  await refocus(b);
  await expect(dialogOf(b).getByText(CHANGED)).toBeVisible();
  await expect(dialogOf(b).getByLabel('용도')).toHaveValue('고치는 중');
  await dialogOf(b).getByRole('button', { name: '저장' }).click();
  await expect(dialogOf(b).getByRole('alert')).toContainText('다른 사용자가 먼저 수정했습니다');

  // 고치는 동안 반납되면 그렇게 알린다.
  await dialogOf(a).getByRole('button', { name: '반납' }).click();
  await dialogOf(a).getByRole('button', { name: '반납' }).click();
  await expect(dialogOf(a).getByRole('button', { name: '할당·예약' })).toBeVisible();
  await refocus(b);
  await expect(dialogOf(b).getByText('먼저 반납했습니다')).toBeVisible();

  // 빈 주소로 보고 닫은 뒤에 등록됐으면, 다시 열 때 등록 양식이 아니라 등록된 내용이 나온다.
  await dialogOf(b).getByRole('button', { name: '닫기' }).click();
  await dialogOf(a).getByLabel('용도').fill('다시 등록');
  await dialogOf(a).getByRole('button', { name: '할당·예약' }).click();
  await expect(dialogOf(a).getByRole('button', { name: '정보 수정' })).toBeVisible();
  await panel(b, '빈 IP 추천').getByRole('link').first().click();
  await expect(dialogOf(b).getByRole('button', { name: '정보 수정' })).toBeVisible();
  await expect(dialogOf(b).getByText('먼저 등록했습니다')).toHaveCount(0);
});

test('해결을 적는 동안 요청이 바뀌면 알리고, 적은 내용으로 이어서 저장한다', async ({
  browser,
}) => {
  const [a, b] = await two(browser);
  await a.goto('/tickets/new');
  await a.getByLabel('요청한 직원').fill('E021');
  await a.getByRole('button', { name: /E021/ }).click();
  await a.getByLabel('제목').fill('함께 보는 요청');
  await a.getByLabel('분류').selectOption({ label: 'PC·노트북' });
  await a.getByRole('button', { name: '등록', exact: true }).click();
  await a.getByRole('link', { name: '요청 열기' }).click();
  const work = panel(a, '처리');
  await work.getByRole('button', { name: '내가 맡기' }).click();
  await work.getByRole('button', { name: '처리 시작' }).click();
  await work.getByRole('button', { name: '해결' }).click();
  await dialogOf(a).getByLabel('조치 내용').fill('케이블을 바꿨습니다.');

  await b.goto(a.url());
  const priority = panel(b, '처리').getByLabel('우선순위');
  await priority.selectOption({ index: 0 });
  await expect(priority).toBeEnabled();

  await refocus(a);
  await expect(dialogOf(a).getByText(CHANGED)).toBeVisible();
  await dialogOf(a).getByRole('button', { name: '확인하고 계속' }).click();
  await expect(dialogOf(a).getByText(CHANGED)).toHaveCount(0);
  await expect(dialogOf(a).getByLabel('조치 내용')).toHaveValue('케이블을 바꿨습니다.');
  await dialogOf(a).getByRole('button', { name: '해결' }).click();
  await expect(a.getByText('케이블을 바꿨습니다.').first()).toBeVisible();
});

test('다른 탭에서 다시 로그인해도 열어 둔 탭에서 한 번 더 누르면 저장된다', async ({ browser }) => {
  const first = await newPerson(browser);
  await withoutLive(first);
  await first.goto('/login');
  await fillLogin(first, 'agent01');
  await expect(first.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  await first.goto('/tickets/new');
  const second = await first.context().newPage();
  await second.goto('/tickets');
  await second.getByRole('button', { name: '로그아웃' }).click();
  await expect(second).toHaveURL(/\/login/);
  await fillLogin(second, 'agent01');
  await expect(second.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();

  await first.getByLabel('요청한 직원').fill('E022');
  await first.getByRole('button', { name: /E022/ }).click();
  await first.getByLabel('제목').fill('탭 두 개');
  await first.getByLabel('분류').selectOption({ label: 'PC·노트북' });
  const submit = first.getByRole('button', { name: '등록', exact: true });
  await submit.click();
  await expect(first.getByRole('alert')).toBeVisible();
  await expect(first.getByLabel('제목')).toHaveValue('탭 두 개');
  await submit.click();
  await expect(first.getByRole('link', { name: '요청 열기' })).toBeVisible();

  // 다른 사람이 로그인했으면 앞사람이 적던 내용을 그 사람 이름으로 저장하지 않는다.
  await first.goto('/tickets/new');
  await first.getByLabel('제목').fill('앞사람이 적던 내용');
  await second.reload();
  await second.getByRole('button', { name: '로그아웃' }).click();
  await expect(second).toHaveURL(/\/login/);
  await fillLogin(second, 'agent02');
  await expect(second.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  await expect(first.getByText('담당자 B').first()).toBeVisible();
  await expect(first.getByLabel('제목')).toHaveValue('');
});

test('권한이 다른 사람으로 다시 로그인하면, 열어 둔 탭은 저장하지 않고 새로 연다', async ({
  browser,
}) => {
  const first = await newPerson(browser);
  await withoutLive(first);
  await first.goto('/login');
  await fillLogin(first, 'admin');
  await expect(first.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  await first.goto('/assets');
  await first.locator('tbody a').first().click();
  await first.getByRole('button', { name: '정보 수정' }).click();
  await first.getByLabel('비고').fill('관리자가 적던 비고');

  const second = await first.context().newPage();
  // 탭끼리 주고받는 알림이 닿지 않아도 서버의 거부를 보고 새로 연다.
  await second.addInitScript(() => {
    BroadcastChannel.prototype.postMessage = () => undefined;
  });
  await second.goto('/tickets');
  await second.getByRole('button', { name: '로그아웃' }).click();
  await expect(second).toHaveURL(/\/login/);
  await fillLogin(second, 'agent01');
  await expect(second.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();

  await first.getByRole('button', { name: '저장', exact: true }).click();
  await expect(first.getByRole('button', { name: '정보 수정' })).toHaveCount(0);
  await expect(first.getByLabel('비고')).toHaveCount(0);
  await expect(first.getByText('담당자 A').first()).toBeVisible();
  await expect(first.getByText('관리자가 적던 비고')).toHaveCount(0);
});

test('다른 탭에서 다시 로그인한 뒤에도 첨부를 한 번 더 고르면 올라간다', async ({ browser }) => {
  const first = await newPerson(browser);
  await withoutLive(first);
  await first.goto('/login');
  await fillLogin(first, 'agent01');
  await expect(first.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
  await first.goto('/tickets?status=IN_PROGRESS');
  await first.locator('tbody a').first().click();
  const attachments = panel(first, '첨부 파일');
  await expect(attachments).toBeVisible();

  const second = await first.context().newPage();
  await second.goto('/tickets');
  await second.getByRole('button', { name: '로그아웃' }).click();
  await expect(second).toHaveURL(/\/login/);
  await fillLogin(second, 'agent01');
  await expect(second.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();

  const file = { name: 'again.txt', mimeType: 'text/plain', buffer: Buffer.from('다시 올림') };
  await attachments.locator('input[type=file]').setInputFiles(file);
  await expect(attachments.getByRole('alert')).toBeVisible();
  await attachments.locator('input[type=file]').setInputFiles(file);
  await expect(attachments.getByRole('link', { name: 'again.txt' })).toBeVisible();
  await expect(attachments.getByRole('alert')).toHaveCount(0);
});

test(
  '다른 탭에서 로그아웃하고 다시 로그인하는 동안 쓰던 내용이 남고, 한 번에 저장된다',
  LIVE,
  async ({ browser }) => {
    const first = await newPerson(browser);
    await first.goto('/login');
    await fillLogin(first, 'agent01');
    await expect(first.getByRole('heading', { level: 1, name: '대시보드' })).toBeVisible();
    const live = () =>
      first.waitForResponse((res) => res.url().endsWith('/api/events') && res.ok());
    const connected = live();
    await first.goto('/tickets/new');
    await connected;
    await first.getByText('자체 업무', { exact: true }).click();
    await first.getByLabel('제목').fill('쓰던 업무');
    await first.getByLabel('내용').fill('적던 내용');

    const second = await first.context().newPage();
    // 탭끼리 주고받는 알림 없이 실시간 연결만으로 확인한다.
    await second.addInitScript(() => {
      BroadcastChannel.prototype.postMessage = () => undefined;
    });
    await second.goto('/tickets');
    await second.getByRole('button', { name: '로그아웃' }).click();
    await expect(second).toHaveURL(/\/login/);
    await second.waitForTimeout(4_000); // 끊긴 탭이 몇 번 다시 이어 보고 거부당한다.
    await expect(first.getByLabel('제목')).toHaveValue('쓰던 업무');
    const again = live();
    const checked = first.waitForResponse((res) => res.url().endsWith('/api/auth/me') && res.ok());
    await fillLogin(second, 'agent01');
    await again;
    await checked;
    await expect(first.getByLabel('제목')).toHaveValue('쓰던 업무');
    await first.getByLabel('분류').selectOption({ label: '정기 점검' });
    await first.getByRole('button', { name: '등록', exact: true }).click();
    await expect(first.getByRole('heading', { level: 1, name: '쓰던 업무' })).toBeVisible();

    // 다른 사람으로 바뀌면 누르지 않아도 처음부터 연다.
    await first.goto('/tickets/new');
    await first.getByLabel('제목').fill('앞사람이 적던 내용');
    await second.reload();
    await second.getByRole('button', { name: '로그아웃' }).click();
    await expect(second).toHaveURL(/\/login/);
    await fillLogin(second, 'agent02');
    await expect(first.getByText('담당자 B').first()).toBeVisible({ timeout: 30_000 });
    await expect(first.getByLabel('제목')).toHaveValue('');
  },
);

test('사용 중지된 관리 담당자는, 네트워크 장비의 다른 항목을 고쳐도 지워지지 않는다', async ({
  browser,
}) => {
  const page = await signIn(browser, 'admin');
  const api = page.context().request;
  const { csrfToken } = await (await api.get('/api/auth/me')).json();
  const headers = { 'x-csrf-token': csrfToken };
  const { items } = await (await api.get('/api/assets?type=SWITCH')).json();
  const device = async () => (await api.get(`/api/assets/${items[0].id}`)).json();
  const { managerId } = (await device()).network;
  const setActive = async (isActive: boolean) => {
    const users = await (await api.get('/api/users')).json();
    const { name, role, employeeId, version } = users.find(
      (u: { id: number }) => u.id === managerId,
    );
    const data = { name, role, employeeId, isActive, version };
    const res = await api.patch(`/api/users/${managerId}`, { headers, data });
    expect(res.ok(), await res.text()).toBe(true);
  };
  await setActive(false);
  try {
    await page.goto(`/assets/${items[0].id}`);
    await page.getByRole('button', { name: '정보 수정' }).click();
    await page.getByLabel('비고').fill('관리 담당자는 그대로');
    const save = page.getByRole('button', { name: '저장', exact: true });
    await save.click();
    await expect(save).toHaveCount(0);
    const saved = await device();
    expect(saved.notes).toBe('관리 담당자는 그대로');
    expect(saved.network.managerId).toBe(managerId);
  } finally {
    await setActive(true);
  }
});

test(
  '네트워크 복귀 때 알림을 즉시 다시 연결하고 작성 중인 글을 보존한다',
  LIVE,
  async ({ browser }) => {
    const page = await signIn(browser, 'agent02');
    // 실제 EventSource의 종료를 유도한 뒤 브라우저의 online 신호를 보낸다.
    await page.addInitScript(() => {
      const connections: EventSource[] = [];
      window.EventSource = class extends EventSource {
        constructor(url: string | URL, options?: EventSourceInit) {
          super(url, options);
          connections.push(this);
          this.addEventListener('ready', () => {
            document.documentElement.dataset.liveCount = String(connections.length);
          });
        }
      };
      window.addEventListener('test-disconnect', () => {
        const last = connections.at(-1);
        last?.dispatchEvent(new Event('error'));
        window.dispatchEvent(new Event('online'));
        // 이미 끊긴 연결에서 뒤늦게 온 오류
        last?.dispatchEvent(new Event('error'));
        document.documentElement.dataset.retries = String(connections.length);
      });
    });
    await page.goto('/tickets/new');
    const html = page.locator('html');
    await expect(html).toHaveAttribute('data-live-count', '1');
    await page.getByLabel('제목').fill('연결이 바뀌는 동안 작성');
    const session = page.waitForResponse((res) => res.url().endsWith('/api/auth/me') && res.ok());
    await page.evaluate(() => window.dispatchEvent(new Event('test-disconnect')));
    await expect(html).toHaveAttribute('data-retries', '2');
    await expect(html).toHaveAttribute('data-live-count', '2');
    await session;
    await expect(page.getByLabel('제목')).toHaveValue('연결이 바뀌는 동안 작성');
  },
);
