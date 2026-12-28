import { randomBytes, randomUUID } from 'node:crypto';
import { intakeContext, maskName, myTicket, requesterTicket, splitProblem } from '@itoc/shared';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  assets,
  attachments,
  categories,
  departments,
  ipAddresses,
  requesterSessions,
  requesterSessionTickets,
  subnets,
  ticketComments,
  tickets,
} from '../src/db/schema.ts';
import { hashAccessCode, newAccessCode } from '../src/lib/access-code.ts';
import { deleteExpiredRequesterSessions, issueFormToken } from '../src/modules/intake/access.ts';
import { hashToken } from '../src/plugins/auth.ts';
import {
  buildTestApp,
  createEmployee,
  createUser,
  sessionHeaders,
  sessionSecret,
} from './helpers.ts';

const app = buildTestApp();
const key = Date.now().toString(36);
const PC_IP = '10.252.0.10';
let employee: Awaited<ReturnType<typeof createEmployee>>;
let staff: Record<string, string>;
let staffId: number;
let pc: number;
let category: number;
let account: number;
let ip = 0;

/** 쿠키를 기억하는 브라우저 하나 */
function browser(address = `10.8.${Math.floor(ip / 250)}.${(ip % 250) + 1}`) {
  const jar = new Map<string, string>();
  const send = async (
    method: 'GET' | 'POST' | 'DELETE',
    url: string,
    payload?: object | Buffer,
    headers: Record<string, string> = {},
  ) => {
    const res = await app.inject({
      method,
      url: `/api/intake${url}`,
      payload,
      remoteAddress: address,
      headers: {
        'x-itoc-client': 'web',
        cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '),
        ...headers,
      },
    });
    for (const c of res.cookies) {
      if (c.value) jar.set(c.name, c.value);
      else jar.delete(c.name);
    }
    return res;
  };
  return { send, jar };
}
type Browser = ReturnType<typeof browser>;

beforeAll(async () => {
  await app.ready();
  const { db } = app;
  const [department] = await db
    .insert(departments)
    .values({ code: `I${key}`, name: `접수-${key}` })
    .returning();
  employee = await createEmployee(db, { departmentId: department?.id, phone: '내선 7777' });
  const user = await createUser(db, { role: 'LEAD' });
  staffId = user.id;
  staff = await sessionHeaders(db, user.id);
  const idOf = async (code: string) =>
    (await db.select().from(categories).where(eq(categories.code, code)))[0]?.id ?? 0;
  category = await idOf('PC');
  account = await idOf('ACCOUNT');
  const [asset] = await db
    .insert(assets)
    .values({
      assetTag: `IN-${key}`,
      type: 'LAPTOP',
      manufacturer: 'LG',
      model: 'gram',
      status: 'IN_USE',
      currentEmployeeId: employee.id,
    })
    .returning();
  pc = asset?.id ?? 0;
  const [subnet] = await db
    .insert(subnets)
    .values({ cidr: '10.252.0.0/24', name: 'intake-test' })
    .returning();
  await db
    .insert(ipAddresses)
    .values({ subnetId: subnet?.id ?? 0, address: PC_IP, status: 'ASSIGNED', assetId: pc });
});
beforeEach(() => {
  ip += 1; // 테스트마다 다른 PC
});
afterAll(() => app.close());

const oldToken = () => issueFormToken(sessionSecret, Date.now() - 10_000);
const retryKey = () => randomBytes(24).toString('base64url');
const form = (values: object = {}) => ({
  formToken: oldToken(),
  retryKey: retryKey(),
  title: '인터넷이 안 돼요',
  categoryId: category,
  name: '김 직원',
  departmentName: `접수-${key}`,
  locationText: '3층',
  employeeNo: employee.employeeNo,
  remember: false,
  confirmDuplicate: true,
  ...values,
});
const code = (res: { json: () => { error: { code: string } } }) => res.json().error.code;
async function submit(b: Browser, values: object = {}) {
  const res = await b.send('POST', '/tickets', form(values));
  expect(res.statusCode, res.body).toBe(201);
  return res.json() as { ticketNo: string; accessCode: string };
}
const open = async (b: Browser, ticketNo: string) => {
  const res = await b.send('GET', `/tickets/${ticketNo}`);
  expect(res.statusCode, res.body).toBe(200);
  return requesterTicket.parse(res.json());
};
const mine = async (b: Browser) =>
  z.array(myTicket).parse((await b.send('GET', '/tickets')).json());
const row = async (ticketNo: string) => {
  const [ticket] = await app.db.select().from(tickets).where(eq(tickets.ticketNo, ticketNo));
  if (!ticket) throw new Error(ticketNo);
  return ticket;
};
/** IT팀이 해결까지 처리한 상태로 만든다. */
async function resolved(ticketNo: string) {
  const { id } = await row(ticketNo);
  const call = (url: string, payload: object) =>
    app.inject({ method: 'POST', url: `/api/tickets/${id}${url}`, headers: staff, payload });
  await call('/assignee', { assigneeId: staffId, version: 1 });
  await call('/transitions', { to: 'IN_PROGRESS', version: 2 });
  await call('/transitions', { to: 'RESOLVED', resolution: '케이블 교체', version: 3 });
  expect((await row(ticketNo)).status).toBe('RESOLVED');
}

describe('접수 화면', () => {
  it('사번으로 찾은 이름은 가리고, 부서와 본인 장비만 알려준다', async () => {
    const res = await browser().send('POST', '/employee', { employeeNo: employee.employeeNo });
    expect(res.json()).toEqual({
      maskedName: '김*원',
      departmentName: `접수-${key}`,
      devices: [expect.objectContaining({ id: pc, shared: false })],
    });
    expect(res.body).not.toContain('7777');
    expect(code(await browser().send('POST', '/employee', { employeeNo: '없음' }))).toBe(
      'EMPLOYEE_NOT_FOUND',
    );
  });

  it('접속 IP가 대장의 장비와 같으면 장비와 사용자를 추정한다', async () => {
    const guess = intakeContext.parse((await browser(PC_IP).send('GET', '/context')).json());
    expect(guess).toMatchObject({ device: { id: pc }, owner: { maskedName: '김*원' } });
    const other = intakeContext.parse((await browser().send('GET', '/context')).json());
    expect(other).toMatchObject({ device: null, owner: null });
    expect(other.categories.every((c) => c.kind === 'REQUEST')).toBe(true);
  });

  it('이름을 가린다', () => {
    expect(['김', '김원', '김직원', '남궁민수'].map(maskName)).toEqual([
      '*',
      '김*',
      '김*원',
      '남**수',
    ]);
  });
});

describe('접수', () => {
  it('이름이 대장과 같은 사번이면 직원과 연결되고 번호와 확인코드를 준다', async () => {
    const b = browser();
    const { ticketNo, accessCode } = await submit(b, { assetIds: [pc] });
    expect(ticketNo).toMatch(/^REQ-\d{4}-\d{5}$/);
    expect(accessCode).toMatch(/^([0-9A-HJKMNP-TV-Z]{4}-){2}[0-9A-HJKMNP-TV-Z]{4}$/);
    const saved = await row(ticketNo);
    expect(saved).toMatchObject({
      requesterId: employee.id,
      requesterName: '김 직원',
      requesterDepartmentId: employee.departmentId,
      channel: 'PORTAL',
      createdBy: null,
    });
    expect(JSON.stringify(saved)).not.toContain(accessCode);
    expect((await open(b, ticketNo)).assets.map((a) => a.id)).toEqual([pc]);
  });

  it('직원 대장에 없고 내선·사번·장비가 없어도 다섯 항목만으로 접수된다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b, {
      employeeNo: undefined,
      name: '홍길동',
      departmentName: '신설 회계팀',
      locationText: '3층',
      title: '모니터 화면이 안 나옵니다.',
    });
    const saved = await row(ticketNo);
    expect(saved).toMatchObject({
      requesterId: null,
      requesterName: '홍길동',
      requesterDepartmentId: null,
      requesterDepartmentName: '신설 회계팀',
      locationText: '3층',
      contactPhone: null,
    });
    const url = `/api/tickets/${saved.id}`;
    expect((await app.inject({ url, headers: staff })).json()).toMatchObject({
      departmentName: '신설 회계팀',
      locationText: '3층',
    });
    for (const missing of ['name', 'departmentName', 'locationText', 'title'])
      expect(code(await browser().send('POST', '/tickets', form({ [missing]: ' ' })))).toBe(
        'VALIDATION_ERROR',
      );
  });

  it('부서는 띄어쓰기가 달라도 대장의 부서와 연결한다', async () => {
    const { ticketNo } = await submit(browser(), {
      employeeNo: undefined,
      departmentName: ` 접수 - ${key.toUpperCase()}`,
    });
    expect(await row(ticketNo)).toMatchObject({
      requesterDepartmentId: employee.departmentId,
      requesterDepartmentName: null,
    });
  });

  it('이 PC의 사용자는 이름이 같을 때만 직원 대장과 연결한다', async () => {
    const same = await submit(browser(PC_IP), { employeeNo: undefined, assetIds: [pc] });
    expect((await row(same.ticketNo)).requesterId).toBe(employee.id);
    const guest = await submit(browser(PC_IP), {
      employeeNo: undefined,
      name: '신입',
      assetIds: [pc],
    });
    expect(await row(guest.ticketNo)).toMatchObject({ requesterId: null, requesterName: '신입' });
  });

  it('남의 사번을 적어도 그 직원의 요청이 되지 않고, 이름이 다르다고 알려 주지 않는다', async () => {
    const { ticketNo } = await submit(browser(), { name: '다른사람', assetIds: [pc] });
    expect(await row(ticketNo)).toMatchObject({ requesterId: null, requesterName: '다른사람' });
    expect(code(await browser().send('POST', '/tickets', form({ employeeNo: '없음' })))).toBe(
      'EMPLOYEE_NOT_FOUND',
    );
  });

  it('중복 검사의 답으로 사번의 이름이 맞는지 알아낼 수 없다', async () => {
    const other = await createEmployee(app.db, { name: '박정답' });
    const answers = async (name: string) => {
      const body = { employeeNo: other.employeeNo, title: `이름 맞히기 ${name}` };
      const spaced = `${name.slice(0, 1)} ${name.slice(1)}`;
      await submit(browser(), { ...body, name });
      const again = form({ ...body, name: spaced, confirmDuplicate: false });
      return code(await browser().send('POST', '/tickets', again));
    };
    expect(await answers('박정답')).toBe('DUPLICATE_REQUEST');
    expect(await answers('박오답')).toBe('DUPLICATE_REQUEST');
  });

  it('본인 것이 아닌 장비는 붙일 수 없다', async () => {
    const other = await createEmployee(app.db);
    const body = form({ employeeNo: other.employeeNo, assetIds: [pc] });
    expect(code(await browser().send('POST', '/tickets', body))).toBe('INVALID_REFERENCE');
  });

  it('문제 내용 한 칸을 제목과 설명으로 나눈다', () => {
    expect(splitProblem(' 화면이 안 나옵니다. ')).toEqual({
      title: '화면이 안 나옵니다.',
      description: '',
    });
    const lines = '화면이 안 나옵니다.\n어제부터요';
    expect(splitProblem(lines)).toEqual({ title: '화면이 안 나옵니다.', description: lines });
    const long = '가'.repeat(300);
    expect(splitProblem(long)).toEqual({ title: `${'가'.repeat(199)}…`, description: long });
  });

  it('같은 화면에서 동시에 여러 번 보내도 한 건이고, 모두 같은 코드를 받는다', async () => {
    const body = form();
    const results = await Promise.all(
      Array.from({ length: 5 }, () => browser().send('POST', '/tickets', body)),
    );
    const [first, ...rest] = results.map((r) => r.json());
    expect(first.ticketNo).toMatch(/^REQ-/);
    for (const r of rest) expect(r).toEqual(first);
    const b = browser();
    const access = await b.send('POST', '/access', { ...first, remember: false });
    expect(access.statusCode).toBe(204);
  });

  it('확인코드는 접수한 화면이 똑같이 다시 보냈을 때만 다시 알려 준다', async () => {
    const formToken = oldToken();
    const same = { formToken, retryKey: retryKey() };
    const created = await submit(browser(), same);
    const other = browser();
    const replay = await other.send('POST', '/tickets', form({ formToken }));
    expect(code(replay)).toBe('FORM_EXPIRED');
    expect(replay.body).not.toContain(created.accessCode);
    expect(other.jar.size).toBe(0);
    // 응답을 못 받은 본인이 다시 보내면 같은 답을 받는다.
    expect(await submit(browser(), same)).toEqual(created);
  });

  it('서명이 없거나 너무 빠르거나 오래된 접수는 거부한다', async () => {
    const post = async (formToken: string) =>
      code(await browser().send('POST', '/tickets', form({ formToken })));
    expect(await post('x.1.y')).toBe('FORM_EXPIRED');
    expect(await post(issueFormToken('다른 비밀값', Date.now() - 10_000))).toBe('FORM_EXPIRED');
    expect(await post(issueFormToken(sessionSecret))).toBe('TOO_MANY_REQUESTS');
    expect(await post(issueFormToken(sessionSecret, Date.now() - 25 * 3_600_000))).toBe(
      'FORM_EXPIRED',
    );
  });

  it('같은 내용을 다시 접수하면 확인을 받는다', async () => {
    // 웹에서 붙여 넣은 이름에는 줄바꿈 없는 공백(U+00A0)이 섞일 수 있다.
    const who = { employeeNo: undefined, name: `중복\u00a0-${key}` };
    await submit(browser(), { ...who, confirmDuplicate: false });
    const again = form({ ...who, confirmDuplicate: false });
    expect(code(await browser().send('POST', '/tickets', again))).toBe('DUPLICATE_REQUEST');
    await submit(browser(), { ...who, confirmDuplicate: true });
    await submit(browser(), { ...who, confirmDuplicate: false, title: '다른 문제' });
  });

  it('한 IP의 같은 요청자는 10분에 5건까지, 같은 IP의 다른 직원은 계속 접수할 수 있다', async () => {
    const shared = browser('10.8.200.1');
    const flood = { employeeNo: undefined, name: `대량-${key}` };
    for (let i = 0; i < 5; i += 1) await submit(shared, flood);
    const sixth = await shared.send('POST', '/tickets', form(flood));
    expect(code(sixth)).toBe('TOO_MANY_REQUESTS');
    for (let i = 0; i < 20; i += 1) {
      await submit(shared, { employeeNo: undefined, name: `동료${i}-${key}` });
    }
  });

  it('한 IP에서 10분에 60건을 넘으면 막는다', async () => {
    const bot = browser('10.8.201.1');
    const statuses = [];
    for (let i = 0; i < 61; i += 1)
      statuses.push((await bot.send('POST', '/tickets', {})).statusCode);
    expect(statuses.slice(0, 60)).not.toContain(429);
    expect(statuses[60]).toBe(429);
  });
});

describe('요청 접근', () => {
  it('요청번호만으로는 조회·답글·상태 변경·첨부·삭제 모두 404', async () => {
    const { ticketNo } = await submit(browser());
    const stranger = browser();
    expect((await stranger.send('GET', `/tickets/${ticketNo}`)).statusCode).toBe(404);
    for (const [url, payload] of [
      ['comments', { body: 'x' }],
      ['transitions', { to: 'CANCELED', version: 1 }],
      ['attachments', undefined],
    ] as const) {
      const res = await stranger.send('POST', `/tickets/${ticketNo}/${url}`, payload);
      expect([url, res.statusCode]).toEqual([url, 404]);
    }
    expect((await stranger.send('DELETE', `/tickets/${ticketNo}`)).statusCode).toBe(404);
    expect(await mine(stranger)).toEqual([]);
    // IT팀 API는 직원에게 열려 있지 않다.
    expect((await app.inject({ url: '/api/tickets' })).statusCode).toBe(401);
  });

  it('다른 PC에서는 번호와 확인코드로 연다. 띄어쓰기·소문자는 봐준다', async () => {
    const { ticketNo, accessCode } = await submit(browser());
    const other = browser();
    const typed = ` ${accessCode.toLowerCase().replaceAll('-', ' ')} `;
    const ok = await other.send('POST', '/access', {
      ticketNo: ticketNo.toLowerCase(),
      accessCode: typed,
      remember: true,
    });
    expect(ok.statusCode, ok.body).toBe(204);
    expect(await open(other, ticketNo)).toMatchObject({ ticketNo, remembered: true });
  });

  it('틀린 코드와 없는 번호를 같은 오류로 답하고, 반복 시도를 막는다', async () => {
    const { ticketNo } = await submit(browser());
    const b = browser();
    const attempt = (no: string) =>
      b.send('POST', '/access', { ticketNo: no, accessCode: newAccessCode(), remember: false });
    expect(code(await attempt(ticketNo))).toBe('INVALID_ACCESS_CODE');
    expect(code(await attempt('REQ-2020-99999'))).toBe('INVALID_ACCESS_CODE');
    for (let i = 0; i < 18; i += 1) await attempt(ticketNo);
    expect((await attempt(ticketNo)).statusCode).toBe(429);
  });

  it('기억하지 않기로 한 요청은 브라우저를 닫으면 사라지고, 기억한 요청만 남는다', async () => {
    const b = browser();
    const kept = await submit(b, { remember: true });
    const temporary = await submit(b, { remember: false, title: '공용 PC에서 쓴 요청' });
    expect((await mine(b)).map((t) => t.ticketNo).sort()).toEqual(
      [kept.ticketNo, temporary.ticketNo].sort(),
    );
    const res = await b.send('POST', '/tickets', form({ title: '쿠키 확인' }));
    const cookie = res.cookies.find((c) => c.name === 'itoc_requests_tmp');
    expect(cookie).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict' });
    expect(cookie?.expires ?? cookie?.maxAge).toBeUndefined();

    b.jar.delete('itoc_requests_tmp'); // 브라우저를 닫음
    expect((await mine(b)).map((t) => t.ticketNo)).toEqual([kept.ticketNo]);
  });

  it.each([true, false])(
    '쿠키 값 하나로는 그 요청만 열리고, 뒤에 접수하거나 연 요청은 열리지 않는다 (기억하기 %s)',
    async (remember) => {
      const shared = browser();
      const first = await submit(shared, { remember });
      const earlier = browser();
      for (const [k, v] of shared.jar) earlier.jar.set(k, v);

      const second = await submit(shared, { remember, title: '다음 요청' });
      const elsewhere = await submit(browser(), { title: '코드로 연 요청' });
      expect((await shared.send('POST', '/access', { ...elsewhere, remember })).statusCode).toBe(
        204,
      );

      expect((await mine(earlier)).map((t) => t.ticketNo)).toEqual([first.ticketNo]);
      for (const { ticketNo } of [second, elsewhere]) {
        expect((await earlier.send('GET', `/tickets/${ticketNo}`)).statusCode).toBe(404);
        const reply = await earlier.send('POST', `/tickets/${ticketNo}/comments`, {
          body: '끼어들기',
        });
        expect(reply.statusCode).toBe(404);
      }
      expect((await mine(shared)).map((t) => t.ticketNo).sort()).toEqual(
        [first, second, elsewhere].map((t) => t.ticketNo).sort(),
      );
    },
  );

  it('뒤에 접수해도 앞 요청을 기억하는 시간은 늘어나지 않는다', async () => {
    const b = browser();
    const first = await submit(b);
    const { id } = await row(first.ticketNo);
    const soon = new Date(Date.now() + 60_000);
    const links = app.db
      .select({ id: requesterSessionTickets.sessionId })
      .from(requesterSessionTickets)
      .where(eq(requesterSessionTickets.ticketId, id));
    const ofFirst = inArray(requesterSessions.id, links);
    await app.db.update(requesterSessions).set({ expiresAt: soon }).where(ofFirst);

    const second = await submit(b, { title: '두 번째' });
    const [session] = await app.db.select().from(requesterSessions).where(ofFirst);
    expect(session?.expiresAt).toEqual(soon);

    await app.db
      .update(requesterSessions)
      .set({ expiresAt: new Date(Date.now() - 1000) })
      .where(ofFirst);
    expect((await mine(b)).map((t) => t.ticketNo)).toEqual([second.ticketNo]);
  });

  it('서버가 만들지 않은 쿠키 값은 이어 쓰지 않고, 같은 요청을 다시 열어도 값이 쌓이지 않는다', async () => {
    const b = browser();
    b.jar.set('itoc_requests_tmp', 'made-up.value');
    const created = await submit(b);
    const cookie = b.jar.get('itoc_requests_tmp') ?? '';
    expect(cookie).toMatch(/^[\w-]{43}$/);
    await b.send('POST', '/access', { ...created, remember: false });
    expect(b.jar.get('itoc_requests_tmp')).toMatch(/^[\w-]{43}$/);
    expect(b.jar.get('itoc_requests_tmp')).not.toBe(cookie);
    expect(await mine(b)).toHaveLength(1);
  });

  it('한 브라우저는 50건까지 기억하고, 넘으면 오래된 것부터 잊는다', async () => {
    const b = browser();
    const { ticketNo } = await submit(browser());
    const { id } = await row(ticketNo);
    const tokens = Array.from({ length: 50 }, () => randomBytes(32).toString('base64url'));
    const expiresAt = new Date(Date.now() + 3_600_000);
    await app.db
      .insert(requesterSessions)
      .values(tokens.map((t) => ({ id: hashToken(t), remember: true, expiresAt })));
    await app.db
      .insert(requesterSessionTickets)
      .values(tokens.map((t) => ({ sessionId: hashToken(t), ticketId: id })));
    b.jar.set('itoc_requests', tokens.join('.'));
    await submit(b, { remember: true });
    const kept = b.jar.get('itoc_requests')?.split('.') ?? [];
    expect(kept).toHaveLength(50);
    expect(kept.slice(0, 49)).toEqual(tokens.slice(1));
  });

  it('한 건씩 또는 모두 지울 수 있고, 지운 뒤에는 쿠키를 되살려도 볼 수 없다', async () => {
    const b = browser();
    const one = await submit(b, { remember: true });
    const two = await submit(b, { remember: true, title: '두 번째' });
    expect((await b.send('DELETE', `/tickets/${one.ticketNo}`)).statusCode).toBe(204);
    expect((await mine(b)).map((t) => t.ticketNo)).toEqual([two.ticketNo]);
    const copied = new Map(b.jar);
    expect((await b.send('DELETE', '/tickets')).statusCode).toBe(204);
    expect(b.jar.size).toBe(0);
    for (const [k, v] of copied) b.jar.set(k, v);
    expect(await mine(b)).toEqual([]);
    expect((await row(two.ticketNo)).status).toBe('NEW'); // 요청 자체는 남는다.
  });

  it('만료된 세션은 쓸 수 없고 정리된다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b);
    await app.db.update(requesterSessions).set({ expiresAt: new Date(Date.now() - 1000) });
    expect((await b.send('GET', `/tickets/${ticketNo}`)).statusCode).toBe(404);
    await deleteExpiredRequesterSessions(app.db);
    expect(await app.db.select().from(requesterSessions)).toEqual([]);
  });

  it('확인코드를 다시 발급하면 이전 코드와 기억된 브라우저를 모두 끊는다', async () => {
    const b = browser();
    const same = { remember: true, formToken: oldToken(), retryKey: retryKey() };
    const { ticketNo, accessCode } = await submit(b, same);
    const { id, version } = await row(ticketNo);
    const url = `/api/tickets/${id}/access-code`;
    const payload = { version };
    const res = await app.inject({ method: 'POST', url, headers: staff, payload });
    const next = res.json().accessCode;
    expect(next).not.toBe(accessCode);
    expect((await row(ticketNo)).accessCodeHash).toBe(hashAccessCode(next));
    expect((await b.send('GET', `/tickets/${ticketNo}`)).statusCode).toBe(404);
    const access = (value: string) =>
      b.send('POST', '/access', { ticketNo, accessCode: value, remember: false });
    expect(code(await access(accessCode))).toBe('INVALID_ACCESS_CODE');
    // 열려 있던 옛 접수 화면에서 같은 양식을 다시 보내도 되살아나지 않는다.
    const replay = await b.send('POST', '/tickets', form(same));
    expect(code(replay)).toBe('FORM_EXPIRED');
    expect((await b.send('GET', `/tickets/${ticketNo}`)).statusCode).toBe(404);
    expect((await access(next)).statusCode).toBe(204);
  });
});

describe('진행 확인', () => {
  it('요청자에게는 내부 메모·전체 이름·IP·작업 기록을 보내지 않는다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b, { assetIds: [pc] });
    const { id } = await row(ticketNo);
    const note = (body: string, isInternal: boolean) =>
      app.inject({
        method: 'POST',
        url: `/api/tickets/${id}/comments`,
        headers: staff,
        payload: { body, isInternal },
      });
    await note('내부 메모입니다', true);
    expect((await mine(b))[0]?.hasUpdate).toBe(false);
    await note('곧 방문하겠습니다', false);
    expect((await mine(b))[0]?.hasUpdate).toBe(true);

    const res = await b.send('GET', `/tickets/${ticketNo}`);
    for (const secret of ['내부 메모', '김직원', '김 직원', PC_IP, '7777'])
      expect(res.body).not.toContain(secret);
    expect(requesterTicket.parse(res.json())).toMatchObject({
      requesterName: '김**원',
      comments: [{ body: '곧 방문하겠습니다', staffName: '테스트' }],
    });
    expect((await mine(b))[0]?.hasUpdate).toBe(false);
  });

  it('답글을 남기고, 해결된 요청을 사유와 함께 다시 열고, 확인해서 종결한다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b);
    await b.send('POST', `/tickets/${ticketNo}/comments`, { body: '3층입니다' });
    const [comment] = await app.db
      .select()
      .from(ticketComments)
      .where(eq(ticketComments.ticketId, (await row(ticketNo)).id));
    expect(comment).toMatchObject({ authorId: null, isInternal: false, body: '3층입니다' });

    await resolved(ticketNo);
    const t = await open(b, ticketNo);
    expect(t.resolutionSummary).toBe('케이블 교체');
    expect(t.transitions.map((x) => x.to).sort()).toEqual(['CLOSED', 'IN_PROGRESS']);
    const move = (body: object) => b.send('POST', `/tickets/${ticketNo}/transitions`, body);
    expect(code(await move({ to: 'IN_PROGRESS', version: t.version }))).toBe('REASON_REQUIRED');
    const reopen = await move({ to: 'IN_PROGRESS', reason: '또 끊겨요', version: t.version });
    expect(reopen.statusCode).toBe(204);
    expect((await open(b, ticketNo)).events.at(-1)).toMatchObject({
      reopened: true,
      by: 'REQUESTER',
      reason: '또 끊겨요',
    });
    expect(code(await move({ to: 'CLOSED', version: t.version }))).toBe('VERSION_CONFLICT');
  });

  it('한 요청에 남길 수 있는 답글 수에는 한도가 있다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b);
    const { id } = await row(ticketNo);
    const fill = (n: number, authorId: number | null) =>
      app.db
        .insert(ticketComments)
        .values(Array.from({ length: n }, () => ({ ticketId: id, authorId, body: '.' })));
    const reply = () => b.send('POST', `/tickets/${ticketNo}/comments`, { body: '한 번 더' });
    const byStaff = () =>
      app.inject({
        method: 'POST',
        url: `/api/tickets/${id}/comments`,
        headers: staff,
        payload: { body: '답변' },
      });
    await fill(99, null);
    expect((await reply()).statusCode).toBe(204);
    expect(code(await reply())).toBe('TOO_MANY_COMMENTS');
    // 직원이 한도를 채워도 담당자는 답할 수 있다.
    expect((await byStaff()).statusCode).toBe(204);
    await fill(399, staffId);
    expect(code(await byStaff())).toBe('TOO_MANY_COMMENTS');
    // 직원의 한도는 자기가 쓴 것만 센다. 섞어 세면 볼 수 없는 내부 메모의 수가 드러난다.
    await app.db
      .delete(ticketComments)
      .where(and(eq(ticketComments.ticketId, id), isNull(ticketComments.authorId)));
    await fill(100, staffId);
    expect((await reply()).statusCode).toBe(204);
  });

  it('요청자는 처리 단계를 건너뛰거나 처리 중인 요청을 취소할 수 없다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b);
    const move = (body: object) => b.send('POST', `/tickets/${ticketNo}/transitions`, body);
    expect(code(await move({ to: 'RESOLVED', version: 1 }))).toBe('VALIDATION_ERROR');
    expect(code(await move({ to: 'CLOSED', version: 1 }))).toBe('TRANSITION_NOT_ALLOWED');
    expect((await move({ to: 'CANCELED', version: 1 })).statusCode).toBe(204);
    expect((await open(b, ticketNo)).status).toBe('CANCELED');
  });

  it('본인 첨부는 올리고 받을 수 있지만 작업 증빙과 남의 첨부는 받을 수 없다', async () => {
    const b = browser();
    const { ticketNo } = await submit(b);
    const boundary = 'b';
    const file = (name: string) =>
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n\r\n메모\r\n--${boundary}--\r\n`,
      );
    const type = { 'content-type': `multipart/form-data; boundary=${boundary}` };
    const up = await b.send('POST', `/tickets/${ticketNo}/attachments`, file('증상.txt'), type);
    expect(up.statusCode, up.body).toBe(204);
    await resolved(ticketNo);
    const { id } = await row(ticketNo);
    const log = await app.inject({
      method: 'POST',
      url: `/api/tickets/${id}/work-logs`,
      headers: staff,
      payload: {
        startedAt: new Date(Date.now() - 600_000),
        endedAt: new Date(Date.now() - 60_000),
        activity: '점검',
      },
    });
    await app.inject({
      method: 'POST',
      url: `/api/tickets/${id}/attachments?workLogId=${log.json().id}`,
      headers: { ...staff, ...type },
      payload: file('증빙.txt'),
    });
    const t = await open(b, ticketNo);
    expect(t.attachments).toMatchObject([{ originalName: '증상.txt', byRequester: true }]);
    const all = await app.inject({ url: `/api/tickets/${id}`, headers: staff });
    const ids = all.json().attachments.map((a: { id: number }) => a.id);
    expect(ids).toHaveLength(2);
    const statuses = await Promise.all(
      ids.map(async (a: number) => (await b.send('GET', `/attachments/${a}`)).statusCode),
    );
    expect(statuses.sort()).toEqual([200, 404]);
    expect((await browser().send('GET', `/attachments/${ids[0]}`)).statusCode).toBe(404);
    // 한도에 걸리는 때로 숨은 증빙 파일의 수를 알 수 없다. 보이는 파일만 10개까지 센다.
    const more = (n: number) =>
      b.send('POST', `/tickets/${ticketNo}/attachments`, file(`${n}.txt`), type);
    for (let n = 2; n <= 10; n += 1) expect((await more(n)).statusCode).toBe(204);
    expect(code(await more(11))).toBe('TOO_MANY_FILES');
  });

  it('직원이 하루에 올릴 수 있는 첨부의 크기에는 주소마다, 전체로 한도가 있다', async () => {
    const MB = 1024 * 1024;
    const b = browser();
    const { ticketNo } = await submit(b);
    const elsewhere = await submit(b);
    const mine = await row(ticketNo);
    const other = await row(elsewhere.ticketNo);
    // 같은 IP를 쓰는 다른 테스트와 섞이지 않게 두 요청의 접속 IP를 정해 둔다.
    const from = (id: number, clientIp: string) =>
      app.db.update(tickets).set({ clientIp }).where(eq(tickets.id, id));
    await from(mine.id, '10.99.0.1');
    await from(other.id, '10.99.0.2');
    const used = (ticketId: number, megabytes: number, createdAt = new Date()) =>
      app.db.insert(attachments).values(
        Array.from({ length: megabytes / 20 }, () => ({
          ticketId,
          originalName: 'a.txt',
          storageKey: randomUUID(),
          mimeType: 'text/plain',
          sizeBytes: 20 * MB,
          sha256: 'x',
          createdAt,
        })),
      );
    const upload = async (no: string) => {
      const res = await b.send(
        'POST',
        `/tickets/${no}/attachments`,
        Buffer.from(
          '--x\r\nContent-Disposition: form-data; name="file"; filename="a.txt"\r\n\r\n메모\r\n--x--\r\n',
        ),
        { 'content-type': 'multipart/form-data; boundary=x' },
      );
      return res.statusCode === 204 ? 'OK' : code(res);
    };
    // 한도를 채운 것은 같은 주소에서 접수한 다른 요청이다.
    const sameAddress = await row((await submit(b)).ticketNo);
    await from(sameAddress.id, '10.99.0.1');
    await used(sameAddress.id, 400, new Date(Date.now() - 25 * 3_600_000));
    expect(await upload(ticketNo)).toBe('OK');
    await used(sameAddress.id, 400);
    expect(await upload(ticketNo)).toBe('UPLOAD_LIMIT');
    expect(await upload(elsewhere.ticketNo)).toBe('OK');

    await from(sameAddress.id, '10.99.0.3');
    await used(sameAddress.id, 640);
    expect(await upload(elsewhere.ticketNo)).toBe('UPLOAD_LIMIT');
    await app.db.delete(attachments).where(eq(attachments.ticketId, sameAddress.id));
  });

  it('계정 요청도 접수는 되지만 확인 여부는 접수로 채워지지 않는다', async () => {
    const { ticketNo } = await submit(browser(), { categoryId: account });
    expect((await row(ticketNo)).identityVerifiedAt).toBeNull();
    const [flagged] = await app.db
      .select()
      .from(categories)
      .where(and(eq(categories.id, account), eq(categories.requiresIdentityCheck, true)));
    expect(flagged).toBeDefined();
  });
});
