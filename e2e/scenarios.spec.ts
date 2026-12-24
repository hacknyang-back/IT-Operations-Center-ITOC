// 시연 시나리오 ①~⑧ (docs/MASTER_PROMPT.md). ⑨ 재시작·복원은 Phase 6, ⑩ 부하는 Phase 7.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { expect, type Page, test } from '@playwright/test';
import { closeEveryone, holdReplies, newPerson, panel, signIn } from './helpers.ts';

/** 엑셀 파일의 모든 칸을 글자로 읽는다. */
interface Workbook {
  xlsx: { load(data: Buffer): Promise<unknown> };
  eachSheet(
    each: (sheet: {
      eachRow(
        each: (row: { eachCell(each: (cell: { text: string }) => void): void }) => void,
      ): void;
    }) => void,
  ): void;
}
const ExcelJS: { Workbook: new () => Workbook } = createRequire(
  new URL('../apps/api/package.json', import.meta.url),
)('exceljs');

test.setTimeout(90_000);
test.afterEach(closeEveryone);

/** 화면을 새로 열어 서버에 저장된 값을 확인한다. */
async function reload(page: Page) {
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor();
}

/** 직원 대장에 없는 사람이 다섯 항목만 채운다. */
async function fillRequest(page: Page, problem: string) {
  await page.goto('/');
  await page.getByLabel('위치').fill('3층');
  await page.getByLabel('부서').fill('회계팀');
  await page.getByLabel('이름').fill('홍길동');
  await page.getByLabel('내선').fill('1234');
  await page.getByLabel('문제 내용').fill(problem);
  // 화면을 연 지 2초 안에 보낸 접수는 자동 접수로 보고 거부한다.
  await page.waitForTimeout(2_000);
}

const receipt = async (page: Page) => ({
  ticketNo: (
    await page
      .getByText(/^REQ-\d{4}-\d{5,}$/)
      .first()
      .innerText()
  ).trim(),
  code: (await page.getByTestId('access-code').innerText()).trim(),
});

async function logWork(page: Page, activity: string) {
  const work = panel(page, '작업 시간');
  await work.getByRole('button', { name: '작업 시간 기록' }).click();
  await work.getByLabel('작업 내용').fill(activity);
  await work.getByRole('button', { name: '기록', exact: true }).click();
  await expect(work.getByText(activity)).toBeVisible();
}

async function resolve(page: Page, text: string) {
  await panel(page, '처리').getByRole('button', { name: '해결' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('조치 내용').fill(text);
  await dialog.getByRole('button', { name: '해결' }).click();
  await expect(dialog).toBeHidden();
}

test('①② 직원이 접수하고 담당자가 처리하고, 재오픈을 거쳐 종결한다', async ({ browser }) => {
  const employee = await newPerson(browser);
  const title = '와이파이 연결이 자꾸 끊겨요';
  let ticket = { ticketNo: '', code: '' };

  await test.step('로그인 없이 접수하고 파일을 첨부한다', async () => {
    await fillRequest(employee, title);
    await employee.getByText('추가 정보 (선택)').click();
    await expect(employee.getByRole('radio', { name: '네트워크·VPN' })).toBeChecked();
    await employee.getByLabel('사번').fill('E012');
    await employee.getByLabel('사번').blur();
    await expect(employee.getByRole('status').filter({ hasText: '팀' })).toBeVisible();
    await employee.locator('input[type=file]').setInputFiles({
      name: '오류 화면.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('오류 로그'),
    });
    await employee.getByRole('button', { name: '접수하기' }).click();
    await expect(employee.getByRole('heading', { name: '접수되었습니다' })).toBeVisible();
    ticket = await receipt(employee);
    await employee.getByRole('link', { name: '진행 상태 보기' }).click();
    await expect(employee.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(employee.getByText('오류 화면.txt')).toBeVisible();
    await employee.getByLabel('답글').fill('오후 3시 이후에 와 주세요.');
    await employee.getByRole('button', { name: '답글 보내기' }).click();
    await expect(employee.getByText('오후 3시 이후에 와 주세요.')).toBeVisible();
  });

  await test.step('다른 PC에서는 번호만으로 볼 수 없고 확인코드가 있어야 열린다', async () => {
    const other = await newPerson(browser);
    await other.goto(`/requests/${ticket.ticketNo}`);
    await expect(other.getByText('기억되어 있지 않습니다')).toBeVisible();
    await expect(other.getByText(title)).toHaveCount(0);
    await other.getByLabel('확인코드').fill('AAAA-BBBB-CCCC');
    await other.getByRole('button', { name: '조회' }).click();
    await expect(other.getByRole('alert')).toBeVisible();
    await other.getByLabel('확인코드').fill(ticket.code);
    await other.getByRole('button', { name: '조회' }).click();
    await expect(other.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await other.context().close();
  });

  const agent = await signIn(browser, 'agent01');
  await test.step('담당자가 맡아 처리하고 작업시간과 조치를 남긴다', async () => {
    await agent.getByRole('link', { name: '요청·업무' }).click();
    await agent.getByLabel('검색').fill(ticket.ticketNo);
    await agent.getByRole('link', { name: title }).click();
    for (const value of ['홍길동', '회계팀', '1234', '3층', '오후 3시 이후에 와 주세요.'])
      await expect(agent.getByText(value, { exact: true }).first()).toBeVisible();
    const work = panel(agent, '처리');
    await work.getByRole('button', { name: '내가 맡기' }).click();
    await work.getByRole('button', { name: '처리 시작' }).click();
    await logWork(agent, '무선 AP 채널 간섭 확인');
    await agent.getByRole('button', { name: '내부 메모' }).click();
    await agent.getByLabel('IT팀만 보는 메모').fill('AP-3F 교체 검토 필요');
    await panel(agent, '대화').getByRole('button', { name: '메모 저장' }).click();
    await expect(panel(agent, '대화').getByText('AP-3F 교체 검토 필요')).toBeVisible();
    await resolve(agent, 'AP 채널을 변경했습니다.');
  });

  await test.step('직원이 조치를 보고 재오픈한다. 내부 메모는 보이지 않는다', async () => {
    await reload(employee);
    await expect(employee.getByText('AP 채널을 변경했습니다.').first()).toBeVisible();
    await expect(employee.getByText('AP-3F 교체 검토 필요')).toHaveCount(0);
    await employee.getByRole('button', { name: '더 봐 주세요' }).click();
    const dialog = employee.getByRole('dialog');
    await dialog.getByLabel('어떤 점이 안 되나요?').fill('회의실에서는 여전히 끊깁니다.');
    await dialog.getByRole('button', { name: '다시 열기' }).click();
    await expect(dialog).toBeHidden();
  });

  await test.step('담당자가 다시 처리하고 직원이 확인하면 종결된다', async () => {
    await reload(agent);
    await expect(agent.getByText('재오픈 1회')).toBeVisible();
    await expect(agent.getByText('회의실에서는 여전히 끊깁니다.')).toBeVisible();
    await resolve(agent, '회의실 AP를 교체했습니다.');
    await reload(employee);
    await employee.getByRole('button', { name: '해결됐어요' }).click();
    await expect(employee.getByRole('button', { name: '해결됐어요' })).toHaveCount(0);
    await reload(agent);
    await expect(agent.getByText('지금 할 수 있는 상태 변경이 없습니다.')).toBeVisible();
  });

  await test.step('공용 PC라면 이 브라우저에서 지울 수 있다', async () => {
    await employee.getByRole('button', { name: '이 브라우저에서 지우기' }).click();
    await expect(employee.getByText('기억된 요청이 없습니다')).toBeVisible();
    const api = `**/api/intake/tickets/${ticket.ticketNo}`;
    await holdReplies(employee, api);
    await employee.goBack();
    await expect(employee).toHaveURL(new RegExp(ticket.ticketNo));
    await expect(employee.getByRole('heading', { level: 1, name: title })).toHaveCount(0);
    await employee.unroute(api);
    await employee.goto(`/requests/${ticket.ticketNo}`);
    await expect(employee.getByText('기억되어 있지 않습니다')).toBeVisible();
  });
});

test('② 전화 요청을 대신 등록하고, 계정 업무는 본인 확인 뒤에만 처리한다', async ({ browser }) => {
  const agent = await signIn(browser, 'agent02');
  await agent.getByRole('link', { name: '업무 등록' }).click();
  await agent.getByLabel('요청한 직원').fill('E020');
  await agent.getByRole('button', { name: /E020/ }).click();
  await agent.getByLabel('제목').fill('그룹웨어 비밀번호 초기화');
  await agent.getByLabel('분류').selectOption({ label: '계정·권한' });
  await agent.getByRole('button', { name: '등록', exact: true }).click();
  await expect(agent.getByTestId('access-code')).toBeVisible();
  await agent.getByRole('link', { name: '요청 열기' }).click();

  const work = panel(agent, '처리');
  await work.getByRole('button', { name: '내가 맡기' }).click();
  await work.getByRole('button', { name: '처리 시작' }).click();
  await expect(work.getByRole('alert')).toContainText('본인');
  const identity = panel(agent, '본인 확인');
  await identity.getByRole('button', { name: '확인 기록' }).click();
  await expect(identity.getByRole('button', { name: '확인 기록' })).toHaveCount(0);
  await work.getByRole('button', { name: '처리 시작' }).click();
  await expect(work.getByRole('button', { name: '해결' })).toBeVisible();
});

/** 지표 카드의 숫자. 같은 이름의 카드는 설명(오늘·이번 주)으로 구분한다. */
const card = (page: Page, name: string, caption = '') =>
  page
    .locator('.hn-m')
    .filter({ has: page.getByRole('button', { name: `${name} 출처 보기`, exact: true }) })
    .filter({ hasText: caption })
    .locator('.hn-m-num > *');
const number = async (value: ReturnType<typeof card>) =>
  Number((await value.innerText()).replaceAll(',', ''));

async function openTodayReport(page: Page) {
  await page.goto('/reports');
  const today = page.waitForResponse((res) => {
    const { pathname, searchParams } = new URL(res.url());
    return pathname === '/api/reports' && searchParams.get('from') === searchParams.get('to');
  });
  await page.getByRole('link', { name: '오늘', exact: true }).click();
  await today;
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
}

test('③ 자체 정기점검이 대시보드와 보고서에 반영된다', async ({ browser }) => {
  const agent = await signIn(browser, 'agent03');
  const before = {
    received: await number(card(agent, '접수', '오늘')),
    completed: await number(card(agent, '완료', '오늘')),
  };
  await openTodayReport(agent);
  const row = panel(agent, '유형별').getByRole('row', { name: /정기 점검/ });
  await expect(panel(agent, '합계 검증')).toBeVisible();
  const completedBefore = (await row.count())
    ? Number(await row.getByRole('cell').nth(2).innerText())
    : 0;

  await agent.getByRole('link', { name: '업무 등록' }).click();
  await agent.getByText('자체 업무', { exact: true }).click();
  await agent.getByLabel('제목').fill('3층 서버실 항온항습기 점검');
  await agent.getByLabel('분류').selectOption({ label: '정기 점검' });
  await agent.getByLabel('내용').fill('필터 상태와 온도 기록 확인');
  const me = await agent
    .getByLabel('담당자')
    .locator('option', { hasText: '담당자 C' })
    .innerText();
  await agent.getByLabel('담당자').selectOption({ label: me });
  await agent.getByRole('button', { name: '등록', exact: true }).click();
  await panel(agent, '처리').getByRole('button', { name: '처리 시작' }).click();
  await logWork(agent, '필터 교체, 온도 23도 확인');
  await resolve(agent, '이상 없음');

  await agent.getByRole('link', { name: '대시보드' }).click();
  await agent.locator('.hn-m').first().waitFor();
  expect(await number(card(agent, '접수', '오늘'))).toBe(before.received + 1);
  expect(await number(card(agent, '완료', '오늘'))).toBe(before.completed + 1);

  await openTodayReport(agent);
  await expect(row.getByRole('cell').nth(2)).toHaveText(String(completedBefore + 1));
});

test('④ 장비를 등록·지급·회수하고 이력을 본다', async ({ browser }) => {
  const admin = await signIn(browser, 'admin');
  await admin.getByRole('link', { name: '장비 대장' }).click();
  await admin.getByRole('link', { name: '장비 등록' }).click();
  await admin.getByLabel('자산번호').fill('E2E-0001');
  await admin.getByLabel('제조사').fill('Lenovo');
  await admin.getByLabel('모델').fill('ThinkPad E2E');
  await admin.getByRole('button', { name: '저장' }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'E2E-0001' })).toBeVisible();

  const assignment = panel(admin, '지급·상태');
  const dialog = admin.getByRole('dialog');
  await assignment.getByRole('button', { name: '지급' }).click();
  await dialog.getByLabel('지급받을 직원').fill('E030');
  await dialog.getByRole('button', { name: /E030/ }).click();
  await dialog.getByRole('button', { name: '지급', exact: true }).click();
  await expect(assignment.getByText('에게 지급됨')).toBeVisible();

  await assignment.getByRole('button', { name: '회수' }).click();
  await dialog.getByLabel('회수 후 상태').selectOption({ label: '수리 중' });
  await dialog.getByRole('button', { name: '회수', exact: true }).click();
  await expect(assignment.getByText('지급되지 않은 장비입니다.')).toBeVisible();

  await reload(admin);
  await expect(panel(admin, '지급 이력').getByText('E030')).toBeVisible();
  const changes = panel(admin, '변경 이력');
  for (const action of ['등록', '지급', '회수'])
    await expect(changes.getByText(action, { exact: true }).first()).toBeVisible();

  // 담당자는 조회만 한다.
  const agent = await signIn(browser, 'agent01');
  await agent.goto(admin.url());
  await expect(agent.getByRole('heading', { level: 1, name: 'E2E-0001' })).toBeVisible();
  await expect(agent.getByRole('button', { name: '정보 수정' })).toHaveCount(0);
  await agent.goto('/assets/new');
  await expect(agent.getByText('페이지를 찾을 수 없습니다.')).toBeVisible();
});

test('⑤⑥ 서브넷·IP를 등록하고 중복을 막으며, 요청에서 장비와 IP를 따라간다', async ({
  browser,
}) => {
  const admin = await signIn(browser, 'admin');
  const dialog = admin.getByRole('dialog');
  const mac = '02:e2:e0:00:00:01';

  await test.step('겹치는 서브넷은 거부하고 새 대역은 등록한다', async () => {
    await admin.getByRole('link', { name: 'IP 대장' }).click();
    await admin.getByRole('button', { name: '서브넷 등록' }).click();
    await dialog.getByLabel('주소 범위 (CIDR)').fill('10.10.10.0/25');
    await dialog.getByLabel('이름').fill('E2E 시험망');
    await dialog.getByRole('button', { name: '저장' }).click();
    await expect(dialog.getByRole('alert')).toContainText('겹');
    await dialog.getByLabel('주소 범위 (CIDR)').fill('172.31.250.0/28');
    await dialog.getByLabel('게이트웨이').fill('172.31.250.1');
    const vlan = await dialog.getByLabel('VLAN').locator('option').nth(1).innerText();
    await dialog.getByLabel('VLAN').selectOption({ label: vlan });
    await dialog.getByRole('button', { name: '저장' }).click();
    await admin.getByRole('link', { name: '172.31.250.0/28' }).click();
    await expect(admin.getByRole('heading', { level: 1, name: /172\.31\.250\.0/ })).toBeVisible();
  });

  await test.step('추천 주소를 장비에 할당한다', async () => {
    const suggest = panel(admin, '빈 IP 추천');
    await suggest.getByRole('link', { name: '172.31.250.2', exact: true }).click();
    await dialog.getByLabel('장비').fill('E2E-0001');
    await dialog.getByRole('button', { name: /E2E-0001/ }).click();
    await dialog.getByLabel('MAC 주소').fill(mac);
    await dialog.getByRole('button', { name: '할당·예약' }).click();
    await expect(dialog.getByRole('button', { name: '반납' })).toBeVisible();
    await dialog.getByRole('button', { name: '닫기' }).click();
  });

  await test.step('같은 MAC과 같은 IP는 막히고 기록된다', async () => {
    await panel(admin, '빈 IP 추천')
      .getByRole('link', { name: '172.31.250.3', exact: true })
      .click();
    await dialog.getByLabel('용도').fill('시험');
    await dialog.getByLabel('MAC 주소').fill(mac);
    await dialog.getByRole('button', { name: '할당·예약' }).click();
    await expect(dialog.getByRole('alert')).toContainText('MAC');
    // 화면에서는 이미 등록된 주소를 새로 할당할 수 없어, 두 사람이 동시에 등록한 경우를 API로 만든다.
    const status = await admin.evaluate(async () => {
      const { csrfToken } = await (await fetch('/api/auth/me')).json();
      const res = await fetch('/api/ips', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-csrf-token': csrfToken },
        body: JSON.stringify({ address: '172.31.250.2', status: 'RESERVED', purpose: '시험' }),
      });
      return res.status;
    });
    expect(status).toBe(409);
    await admin.goto('/network/duplicates');
    await expect(admin.getByRole('row', { name: /172\.31\.250\.2.*IP 중복/ })).toBeVisible();
    await expect(admin.getByRole('row', { name: /172\.31\.250\.3.*MAC 중복/ })).toBeVisible();
  });

  await test.step('⑥ 요청 → 장비 → IP·서브넷·VLAN이 한 화면에서 이어진다', async () => {
    const agent = await signIn(browser, 'agent01');
    await agent.goto('/tickets/new');
    await agent.getByLabel('요청한 직원').fill('E031');
    await agent.getByRole('button', { name: /E031/ }).click();
    await agent.getByLabel('제목').fill('노트북이 내부망에 접속되지 않음');
    await agent.getByLabel('분류').selectOption({ label: '네트워크·VPN' });
    await agent.getByRole('button', { name: '등록', exact: true }).click();
    await agent.getByRole('link', { name: '요청 열기' }).click();
    const assets = panel(agent, '장비와 IP');
    await assets.getByLabel('장비 연결').fill('E2E-0001');
    await assets.getByRole('button', { name: /E2E-0001/ }).click();
    await expect(assets.getByText(/172\.31\.250\.0\/28.*VLAN/)).toBeVisible();
    await assets.getByRole('link', { name: 'E2E-0001' }).click();
    await expect(panel(agent, '관련 요청·업무').getByText('노트북이 내부망에')).toBeVisible();
    await expect(panel(agent, 'IP 주소').getByText('172.31.250.2')).toBeVisible();
  });
});

test('⑦ 팀장이 담당자별 실적을 보고 Excel·CSV·PDF로 내려받는다', async ({ browser }) => {
  const lead = await signIn(browser, 'lead');
  await expect(panel(lead, '담당자별 진행').getByRole('row')).toHaveCount(5); // 제목 + 4명

  // 숫자를 누르면 같은 건수의 목록이 열린다.
  const open = card(lead, '미완료(현재)');
  const count = await open.innerText();
  await open.click();
  await expect(lead.getByText(new RegExp(`전체 ${count}건 중`))).toBeVisible();

  await lead.goto('/reports');
  await lead.getByRole('link', { name: '지난달' }).click();
  await lead.getByLabel('담당자', { exact: true }).selectOption({ label: '담당자 A' });
  await expect(panel(lead, '담당자별').getByRole('row')).toHaveCount(3); // 제목 + A + 합계
  await expect(panel(lead, '합계 검증')).toContainText('합계 일치');
  const completed = await card(lead, '완료').innerText();

  const download = async (name: string) => {
    const [file] = await Promise.all([
      lead.waitForEvent('download'),
      lead.getByRole('link', { name: `내려받기 ${name}` }).click(),
    ]);
    return readFile(await file.path());
  };
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(await download('Excel'));
  const cells: string[] = [];
  book.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => cells.push(cell.text))));
  expect(cells).toContain(completed);
  expect(cells).toContain('담당자 A');
  expect((await download('CSV')).toString('utf8')).toContain('담당자 A');
  expect((await download('PDF')).subarray(0, 5).toString()).toBe('%PDF-');
  await reload(lead);
  await expect(panel(lead, '출력 이력').getByRole('row')).toHaveCount(4);

  // 담당자는 남의 실적을 고를 수 없고 주소로도 볼 수 없다.
  const agent = await signIn(browser, 'agent01');
  await agent.goto('/reports');
  await expect(agent.getByText('본인이 처리한 업무의 실적만')).toBeVisible();
  await expect(agent.getByLabel('담당자', { exact: true })).toHaveCount(0);
  const other = await agent.evaluate(async () => {
    const agents: { id: number; name: string }[] = await (await fetch('/api/agents')).json();
    const id = agents.find((a) => a.name === '담당자 B')?.id;
    return (await fetch(`/api/reports?from=2026-01-01&to=2026-01-31&agentId=${id}`)).status;
  });
  expect(other).toBe(403);
});

test('⑧ 로그인하지 않은 직원은 관리 화면과 API에 접근할 수 없다', async ({ browser }) => {
  const employee = await newPerson(browser);
  for (const path of ['/dashboard', '/tickets', '/assets', '/network', '/employees', '/reports']) {
    await employee.goto(path);
    await expect(employee, path).toHaveURL(/\/login/);
  }
  for (const path of [
    '/api/dashboard',
    '/api/tickets',
    '/api/tickets/1',
    '/api/assets/1',
    '/api/ips',
    '/api/employees',
    '/api/reports?from=2026-01-01&to=2026-01-31',
    '/api/attachments/1',
  ]) {
    expect((await employee.request.get(path)).status(), path).toBe(401);
  }
  // 접수로 생긴 쿠키로도 관리 API를 쓸 수 없다.
  await fillRequest(employee, '프린터에 종이가 걸렸어요');
  await employee.getByRole('button', { name: '접수하기' }).click();
  await receipt(employee);
  expect((await employee.request.get('/api/tickets')).status()).toBe(401);
});
