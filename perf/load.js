// 동시 사용자 부하 시험(QUALITY_GATES 6절). 실행: scripts/perf.sh [동시 사용자 수] [시간]
// 절반은 직원(접수 화면 → 접수 → 내 요청 조회), 절반은 담당자(목록·검색 → 상세 → 대시보드 → 메모)로 움직인다.
import { check, fail, sleep } from 'k6';
import exec from 'k6/execution';
import http from 'k6/http';

const base = `${__ENV.BASE_URL}/api`;
export const options = {
  scenarios: {
    people: {
      executor: 'constant-vus',
      vus: Number(__ENV.VUS || 10),
      duration: __ENV.DURATION || '2m',
    },
  },
  insecureSkipTLSVerify: true, // 시험용 사내 CA
  noCookiesReset: true,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};

const json = { 'content-type': 'application/json', 'x-itoc-client': 'web' };
const ok = (res, name, status = 200) => check(res, { [name]: (r) => r.status === status });
const get = (path, name = path) => {
  const res = http.get(base + path, { tags: { name } });
  ok(res, `GET ${name}`);
  return res;
};
const send = (path, body, status, name = path, headers = {}) => {
  const res = http.post(base + path, JSON.stringify(body), {
    headers: { ...json, ...headers },
    tags: { name },
  });
  ok(res, `POST ${name}`, status);
  return res;
};

function employee() {
  const { formToken, categories } = get('/intake/context').json();
  sleep(2.5 + Math.random()); // 화면을 연 지 2초 안의 접수는 자동 접수로 거부한다.
  const id = `${exec.vu.idInTest}-${exec.vu.iterationInScenario}`;
  const res = send(
    '/intake/tickets',
    {
      formToken,
      retryKey: 'load-test-retry-key-000',
      title: `부하 시험 ${id}`,
      description: `부하 시험 ${id}`,
      categoryId: categories[exec.vu.iterationInScenario % categories.length].id,
      name: `부하${id}`,
      departmentName: '회계팀',
      locationText: '3층',
      contactPhone: '1234',
      remember: false,
    },
    201,
  );
  const { ticketNo } = res.json();
  get('/intake/tickets');
  get(`/intake/tickets/${ticketNo}`, '/intake/tickets/:no');
  sleep(1);
}

let csrf = '';
function staff() {
  if (!csrf) {
    const loginId = `agent0${1 + (exec.vu.idInTest % 3)}`;
    const res = send('/auth/login', { loginId, password: __ENV.PASSWORD }, 200);
    if (res.status !== 200) fail(`로그인 실패: ${res.status} ${res.body}`);
    csrf = res.json().csrfToken;
  }
  const { items } = get('/tickets?status=OPEN').json();
  sleep(0.5 + Math.random());
  get(`/tickets?q=${encodeURIComponent('노트북')}`, '/tickets?q');
  const ticket = items[Math.floor(Math.random() * items.length)];
  get(`/tickets/${ticket.id}`, '/tickets/:id');
  send(
    `/tickets/${ticket.id}/comments`,
    { body: '부하 시험 메모', isInternal: true },
    204,
    '/tickets/:id/comments',
    { 'x-csrf-token': csrf },
  );
  sleep(0.5 + Math.random());
  get('/dashboard');
  get('/notifications');
  sleep(1);
}

export default function person() {
  if (exec.vu.idInTest % 2) employee();
  else staff();
}
