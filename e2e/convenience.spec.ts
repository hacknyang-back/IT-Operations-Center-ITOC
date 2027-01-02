// v1.2.0 편의 기능: 대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰, 자동 종결, 조회 끝내기
import { readFile } from 'node:fs/promises';
import { request as httpsRequest } from 'node:https';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { closeEveryone, E2E_PASSWORD, LIVE, newPerson, panel, signIn, testCa } from './helpers.ts';

test.setTimeout(90_000);
test.use({ actionTimeout: 10_000 });
test.afterEach(closeEveryone);

/** 1×1 PNG */
const PHOTO = {
  name: '오류 화면.png',
  mimeType: 'image/png',
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64',
  ),
};

/** 직원이 접수하고, 진행 상태 화면을 연 채로 둔다. */
async function newRequest(browser: Browser, name: string, problem: string) {
  const employee = await newPerson(browser);
  await employee.goto('/');
  await employee.getByLabel('위치').fill('3층');
  await employee.getByLabel('부서').fill('회계팀');
  await employee.getByLabel('이름').fill(name); // 한 사람이 잇달아 접수하는 수에 한도가 있다.
  await employee.getByLabel('내선').fill('1234');
  await employee.getByLabel('문제 내용').fill(problem);
  await employee.waitForTimeout(2_000); // 2초 안에 보낸 접수는 자동 접수로 본다.
  await employee.getByRole('button', { name: '접수하기' }).click();
  await employee.getByRole('link', { name: '진행 상태 보기' }).click();
  await expect(employee.getByRole('heading', { level: 1, name: problem })).toBeVisible();
  return { employee, ticketNo: new URL(employee.url()).pathname.split('/').at(-1) ?? '' };
}

/** 담당자가 요청을 찾아 연다. */
async function openTicket(agent: Page, ticketNo: string) {
  await agent.goto(`/tickets?q=${ticketNo}`);
  await agent
    .locator('main a[href^="/tickets/"]:not([href="/tickets/new"]):visible')
    .first()
    .click();
  await expect(agent.getByText(ticketNo).first()).toBeVisible();
}

const chatWindow = (page: Page) => page.getByRole('dialog', { name: /^대화/ });
const boxOf = async (page: Page) => {
  const box = await chatWindow(page).boundingBox();
  if (!box) throw new Error('대화창이 보이지 않는다');
  return box;
};

test(
  '대화창을 옮기고 크기를 바꾸고, 쓰던 글이 남고, 상대 화면에 바로 뜬다',
  LIVE,
  async ({ browser }) => {
    const { employee, ticketNo } = await newRequest(browser, '김하나', '모니터가 깜빡거립니다');
    const agent = await signIn(browser, 'agent01');
    await openTicket(agent, ticketNo);
    await panel(agent, '처리').getByRole('button', { name: '내가 맡기' }).click();

    await test.step('키보드와 끌기로 옮기고 크기를 바꾼다', async () => {
      await agent.getByRole('button', { name: '창으로 열기' }).click();
      const before = await boxOf(agent);
      await agent.getByRole('button', { name: /대화창 옮기기/ }).focus();
      await agent.keyboard.press('ArrowLeft');
      await agent.keyboard.press('Shift+ArrowUp');
      const moved = await boxOf(agent);
      expect(moved.x).toBeLessThan(before.x);
      expect(moved.height).toBeLessThan(before.height);
      await agent.mouse.move(moved.x + 100, moved.y + 20);
      await agent.mouse.down();
      await agent.mouse.move(moved.x - 100, moved.y + 60, { steps: 5 });
      await agent.mouse.up();
      expect((await boxOf(agent)).x).toBeCloseTo(moved.x - 200, 0);
    });

    await test.step('쓰던 글과 창 자리는 새로 고쳐도 남고, 뒤로 가기로 닫힌다', async () => {
      await agent.getByLabel('직원에게 보내는 답변').fill('곧 올라가겠습니다.');
      const placed = await boxOf(agent);
      await agent.reload();
      await expect(chatWindow(agent)).toBeVisible();
      expect((await boxOf(agent)).x).toBeCloseTo(placed.x, 0);
      await agent.goBack();
      await expect(chatWindow(agent)).toHaveCount(0);
      await expect(agent.getByLabel('직원에게 보내는 답변')).toHaveValue('곧 올라가겠습니다.');
    });

    await test.step('보내는 순간 로그인이 끝나 있어도 쓰던 글은 남는다', async () => {
      const url = agent.url();
      const cookies = await agent.context().cookies();
      await agent.context().clearCookies();
      await agent.getByLabel('직원에게 보내는 답변').press('Control+Enter');
      await expect(agent).toHaveURL(/\/login/);
      await agent.context().addCookies(cookies);
      await agent.goto(url);
      await expect(agent.getByLabel('직원에게 보내는 답변')).toHaveValue('곧 올라가겠습니다.');
    });

    await test.step('답변은 직원 화면에 새로 고치지 않아도 뜨고, 내부 메모는 가지 않는다', async () => {
      await agent.getByLabel('직원에게 보내는 답변').press('Control+Enter');
      await expect(employee.getByText('곧 올라가겠습니다.')).toBeVisible();
      await agent.getByRole('button', { name: '내부 메모' }).click();
      await agent.getByLabel('IT팀만 보는 메모').fill('패널 교체 예정');
      await agent.getByRole('button', { name: '메모 저장' }).click();
      const memo = panel(agent, '대화').getByRole('listitem').filter({ hasText: '패널 교체 예정' });
      await expect(memo.getByText('내부 메모 · 직원에게 보이지 않음')).toBeVisible();
      // 직원이 받는 자료 자체에 메모가 없어야 한다.
      const body = await employee.evaluate(
        async (no) => (await fetch(`/api/intake/tickets/${no}`)).text(),
        ticketNo,
      );
      expect(body).toContain('곧 올라가겠습니다.');
      expect(body).not.toContain('패널 교체 예정');
    });

    await test.step('사진을 크게 보고 원본을 받는다. 지우면 빈 말풍선이 남지 않는다', async () => {
      await employee.locator('input[type=file]').setInputFiles(PHOTO);
      await employee.getByRole('button', { name: '답글 보내기' }).click();
      await agent.getByRole('button', { name: '오류 화면.png 크게 보기' }).click();
      const viewer = agent.getByRole('dialog', { name: '오류 화면.png' });
      await viewer.getByRole('button', { name: '실제 크기' }).last().click();
      const [file] = await Promise.all([
        agent.waitForEvent('download'),
        viewer.getByRole('link', { name: /원본 받기/ }).click(),
      ]);
      expect(await readFile(await file.path())).toEqual(PHOTO.buffer);
      await agent.keyboard.press('Escape');

      const count = await panel(agent, '대화').getByRole('listitem').count();
      await employee.getByRole('button', { name: '지우기: 오류 화면.png' }).click();
      await employee.getByRole('dialog').getByRole('button', { name: '지우기' }).click();
      await expect(panel(agent, '대화').getByRole('listitem')).toHaveCount(count - 1);
      await expect(agent.getByText('오류 화면.png')).toHaveCount(0);
    });
  },
);

test(
  '동료에게 묻고 답하면 종과 할 일에 바로 뜨고, 끝난 뒤에는 이력만 남는다',
  LIVE,
  async ({ browser }) => {
    const { employee, ticketNo } = await newRequest(browser, '김두리', '메일이 보내지지 않아요');
    const agent = await signIn(browser, 'agent01');
    const colleague = await signIn(browser, 'agent02');
    const bell = colleague.getByRole('link', { name: /알림/ });
    const unread = Number((await bell.innerText()).trim() || 0);

    await openTicket(agent, ticketNo);
    await panel(agent, '처리').getByRole('button', { name: '내가 맡기' }).click();
    const ask = panel(agent, '동료에게 묻기');
    await ask.getByLabel('물어볼 동료').selectOption({ label: '담당자 B' });
    await ask.getByLabel('묻고 싶은 것').fill('메일 서버 점검이 있었나요?');
    await ask.getByRole('button', { name: '부탁하기' }).click();

    await expect(bell).toHaveText(String(unread + 1)); // 새로 고치지 않는다.
    await colleague.goto('/feedback?view=todo');
    const item = colleague.getByRole('article').filter({ hasText: '메일 서버 점검이 있었나요?' });
    await item.getByLabel('내 답').fill('어제 저녁에 재시작했습니다.');
    await item.getByRole('button', { name: '답하기' }).click();
    await expect(item).toHaveCount(0);
    await expect(ask.getByText('어제 저녁에 재시작했습니다.')).toBeVisible();
    await colleague.getByRole('link', { name: '주고받은 이력' }).click();
    await expect(colleague.getByText('어제 저녁에 재시작했습니다.')).toBeVisible();

    // 주고받지도 맡지도 않은 담당자에게는 있다고도 없다고도 하지 않는다.
    const third = await signIn(browser, 'agent03');
    await openTicket(third, ticketNo);
    const seen = panel(third, '동료에게 묻기');
    await expect(seen.getByText('내가 볼 수 있는 내용이 없습니다.')).toBeVisible();
    await expect(seen.getByRole('article')).toHaveCount(0);

    const body = await employee.evaluate(
      async (no) => (await fetch(`/api/intake/tickets/${no}`)).text(),
      ticketNo,
    );
    expect(body).not.toContain('메일 서버 점검');
    expect(body).not.toContain('재시작했습니다');
  },
);

test('숫자 카드가 그 목록을 열고, 다른 조건과 함께 쓰고 한 번에 푼다', async ({ browser }) => {
  const agent = await signIn(browser, 'agent01');
  await agent.goto('/tickets');
  const cards = agent.getByRole('navigation', { name: '상태별 요청 수' });
  await agent.getByRole('button', { name: '내 담당만' }).click();
  await expect(agent).toHaveURL(/assignee=me/);
  const working = cards.getByRole('link', { name: /처리 중·대기/ });
  await expect(async () => {
    const count = (await working.locator('b').innerText()).trim();
    await working.click();
    await expect(agent.getByText(new RegExp(`전체 ${count}건 중`))).toBeVisible({ timeout: 2_000 });
  }).toPass();
  await expect(agent).toHaveURL(/assignee=me/);
  await expect(working).toHaveAttribute('aria-current', /.+/);
  await agent.getByRole('link', { name: '조건 지우기' }).click();
  await expect(agent).not.toHaveURL(/assignee|status/);
});

test('자리를 찾고, 관리자가 키보드와 끌기로 옮기고, 요청에서 바로 간다', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  await admin.goto('/seats');
  await expect(admin.getByText('실제 네트워크를 찾은 결과가 아닙니다')).toBeVisible();
  const map = admin.getByRole('group', { name: '배치도' });
  const seat = map.getByRole('button', { name: /^B-1 / });
  await admin.getByRole('button', { name: '배치 고치기' }).click();
  await seat.click();
  await admin.keyboard.press('ArrowDown');
  await expect(seat).toHaveAccessibleName(/1열 3행/);
  await expect(admin.getByText('B-1 자리를 1열 3행으로 옮겼습니다.')).toBeAttached();

  const from = await seat.boundingBox();
  const grid = await map.boundingBox();
  if (!from || !grid) throw new Error('배치도가 보이지 않는다');
  await admin.mouse.move(from.x + 20, from.y + 20);
  await admin.mouse.down();
  await admin.mouse.move(grid.x + grid.width * (2.5 / 12), from.y + 20, { steps: 6 });
  await admin.mouse.up();
  await expect(seat).toHaveAccessibleName(/3열 3행/);
  await admin.reload();
  await expect(seat).toHaveAccessibleName(/3열 3행/);

  // 찾으면 다른 층이어도 그 층의 배치도에 표시되고, 누르면 그 자리를 고른다. 담당자는 볼 수만 있다.
  const agent = await signIn(browser, 'agent01');
  await agent.goto('/seats');
  await agent.getByLabel('자리 찾기').fill('E031');
  await expect(agent.locator('.itoc-seat[data-found=true]')).toBeVisible();
  await agent.getByRole('listitem').getByRole('button').first().click();
  await expect(panel(agent, '고른 자리').getByText('E031')).toBeVisible();
  await expect(agent.locator('.itoc-seat[data-found=true][aria-pressed=true]')).toBeVisible();
  await expect(agent.getByRole('button', { name: '배치 고치기' })).toHaveCount(0);

  await agent.goto('/tickets?status=OPEN&kind=REQUEST');
  const id = await agent.evaluate(async () => {
    const list: { items: { id: number }[] } = await (
      await fetch('/api/tickets?kind=REQUEST&pageSize=50')
    ).json();
    for (const { id } of list.items) {
      const ticket: { requesterSeatId: number | null } = await (
        await fetch(`/api/tickets/${id}`)
      ).json();
      if (ticket.requesterSeatId) return id;
    }
    return 0;
  });
  await agent.goto(`/tickets/${id}`);
  await agent.getByRole('link', { name: '자리 배치도에서 보기' }).click();
  await expect(agent.locator('.itoc-seat[aria-pressed=true]')).toBeVisible();
});

for (const width of [320, 360, 390])
  test(`휴대폰 ${width}px에서 접수 확인, 배정, 대화, 완료까지 한다`, LIVE, async ({ browser }) => {
    const { employee, ticketNo } = await newRequest(
      browser,
      `김폭${width}`,
      `키보드가 눌리지 않아요 ${width}`,
    );
    const agent = await signIn(browser, 'agent01');
    await agent.setViewportSize({ width, height: 700 });

    /** 가로로 넘치지 않고, 아래 메뉴와 버튼 줄이 화면 안에서 서로 겹치지 않는다. */
    const fits = async () => {
      expect(
        await agent.evaluate(() => {
          const bottom = [
            ...document.querySelectorAll('.hn-main, .itoc-phonebar, .hn-statusbar, .itoc-phonenav'),
          ].map((el) => el.getBoundingClientRect());
          return {
            overflow: document.documentElement.scrollWidth - innerWidth,
            overlap: bottom.some((box, i) => i > 0 && box.top < (bottom[i - 1]?.bottom ?? 0) - 1),
            below: Math.max(...bottom.map((box) => box.bottom)) > innerHeight + 1,
            clipped: [...document.querySelectorAll('.itoc-phonenav :is(a, button)')].some(
              (el) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight,
            ),
          };
        }),
      ).toEqual({ overflow: 0, overlap: false, below: false, clipped: false });
    };

    await agent.getByRole('navigation', { name: '빠른 메뉴' }).getByText('요청').click();
    await expect(agent.getByRole('heading', { level: 1, name: '요청·업무' })).toBeVisible();
    await fits();
    await openTicket(agent, ticketNo);
    const bar = agent.locator('.itoc-phonebar');
    await bar.getByRole('button', { name: '내가 맡기' }).click();
    await bar.getByRole('button', { name: '처리 시작' }).click();
    await expect(bar.getByRole('button', { name: '해결' })).toBeVisible();
    await fits();

    await bar.getByRole('button', { name: '대화창' }).click();
    expect(await boxOf(agent)).toEqual({ x: 0, y: 0, width, height: 700 });
    await agent.getByLabel('직원에게 보내는 답변').fill('새 키보드를 가져가겠습니다.');
    await agent.getByRole('button', { name: '답변 보내기' }).click();
    await expect(employee.getByText('새 키보드를 가져가겠습니다.')).toBeVisible();
    await agent.goBack();
    await expect(chatWindow(agent)).toHaveCount(0);

    await panel(agent, '작업 시간').getByRole('button', { name: '작업 시간 기록' }).click();
    await panel(agent, '작업 시간').getByLabel('작업 내용').fill('키보드 교체');
    await panel(agent, '작업 시간').getByRole('button', { name: '기록', exact: true }).click();
    await bar.getByRole('button', { name: '해결' }).click();
    await agent.getByRole('dialog').getByLabel('조치 내용').fill('키보드를 바꿨습니다.');
    await agent.getByRole('dialog').getByRole('button', { name: '해결' }).click();
    await expect(employee.getByRole('button', { name: '해결됐어요' })).toBeVisible();
    await fits();
    for (const path of ['/feedback?view=history', '/seats', '/reports']) {
      await agent.goto(path);
      await agent.getByRole('heading', { level: 1 }).waitFor();
      await fits();
    }
  });

test('자동 종결 시간을 바꿔도 이미 기다리던 요청의 종결 시각은 그대로다', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  const waiting = () =>
    admin.evaluate(async () => {
      const list: { items: { id: number }[] } = await (
        await fetch('/api/tickets?status=RESOLVED&pageSize=5')
      ).json();
      return Promise.all(
        list.items.map(async ({ id }) => {
          const t: { autoCloseAt: string } = await (await fetch(`/api/tickets/${id}`)).json();
          return t.autoCloseAt;
        }),
      );
    });
  const before = await waiting();
  expect(before.length).toBeGreaterThan(0);
  await admin.goto('/users');
  const setting = panel(admin, '자동 종결');
  await expect(setting.getByLabel('기다리는 시간')).toHaveValue('7');
  await setting.getByLabel('단위').selectOption({ label: '시간' });
  await setting.getByLabel('기다리는 시간').fill('1');
  await setting.getByRole('button', { name: '저장' }).click();
  await expect(setting.getByRole('button', { name: '저장' })).toBeDisabled();
  await admin.reload();
  await expect(setting.getByLabel('기다리는 시간')).toHaveValue('1');
  expect(await waiting()).toEqual(before);
  await setting.getByLabel('단위').selectOption({ label: '일' });
  await setting.getByLabel('기다리는 시간').fill('7');
  await setting.getByRole('button', { name: '저장' }).click();
  await admin.reload();
  await expect(setting.getByLabel('기다리는 시간')).toHaveValue('7');
});

test('공용 PC에서 조회를 끝내면 요청과 쓰던 글이 남지 않는다', async ({ browser }) => {
  const { employee, ticketNo } = await newRequest(browser, '김세찬', '비밀번호를 잊었어요');
  await employee.getByLabel('답글').fill('쓰다 만 글');
  await employee.getByRole('button', { name: '조회 끝내기' }).click();
  await employee.getByRole('dialog').getByRole('button', { name: '지우고 끝내기' }).click();
  await expect(employee.getByRole('button', { name: '조회 끝내기' })).toHaveCount(0);
  expect(await employee.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('쓰다 만 글');
  await employee.goto(`/requests/${ticketNo}`);
  await expect(employee.getByText('기억되어 있지 않습니다')).toBeVisible();
});

test('nginx를 지나서도 알림이 바로 오고, 로그아웃하면 끊긴다', async ({ baseURL, playwright }) => {
  const api = await playwright.request.newContext({ baseURL, ignoreHTTPSErrors: true });
  const login = await api.post('/api/auth/login', {
    data: { loginId: 'agent03', password: E2E_PASSWORD },
    headers: { 'x-itoc-client': 'web' },
  });
  const { csrfToken }: { csrfToken: string } = await login.json();
  const { cookies } = await api.storageState();
  const { port } = new URL(baseURL ?? '');
  const started = Date.now();
  let text = '';
  const ended = new Promise<void>((resolve, reject) => {
    const req = httpsRequest({
      host: '127.0.0.1',
      port,
      path: '/api/events',
      headers: { cookie: cookies.map((c) => `${c.name}=${c.value}`).join('; ') },
      servername: 'localhost',
      ca: testCa(),
    });
    req.on('response', (res) => {
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (text += chunk));
      res.on('end', resolve);
      res.on('error', () => resolve());
    });
    req.on('error', reject);
    req.end();
  });
  await expect.poll(() => text).toContain('event: ready'); // 모았다 보내면 여기서 멈춘다.
  const out = await api.post('/api/auth/logout', {
    headers: { 'x-itoc-client': 'web', 'x-csrf-token': csrfToken },
    data: {},
  });
  expect(out.status()).toBe(204);
  await ended;
  expect(Date.now() - started).toBeLessThan(10_000);
  await api.dispose();
});
