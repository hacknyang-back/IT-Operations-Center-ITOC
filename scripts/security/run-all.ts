// 보안 점검 실행기. 사용법은 run-all.sh 참고. 원본 로그는 .data/security/(커밋하지 않음), 요약은 docs/evidence/<날짜>/.
// 도구가 없으면 BLOCKED, 실행하지 않으면 NOT TESTED, 실행 중 오류는 FAIL이다. 통과를 기본값으로 쓰지 않는다.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, homedir, hostname, networkInterfaces, totalmem } from 'node:os';
import { join } from 'node:path';
import { format } from 'prettier';
import { z } from 'zod';
import {
  trustRegister,
  type TrustReport,
  trustReport,
  type Verdict,
} from '../../packages/shared/trust.ts';
import { expire, renderDoc } from './report.ts';

process.chdir(join(import.meta.dirname, '../..'));
const ROOT = process.cwd();
const DATA = join(ROOT, '.data/security');
const TOOLS = process.env.ITOC_SECURITY_TOOLS ?? join(homedir(), '.local/share/itoc-security');
const REPORT = 'apps/web/public/security-trust.json';
const INSTALLED = '/opt/itoc/current';
mkdirSync(DATA, { recursive: true });
const say = (line: string) => process.stdout.write(`${line}\n`);

type Text = { ko: string; en: string };
interface Result {
  tool: string;
  verdict: Verdict;
  result: Text;
  /** docs/evidence에 남길 요약 */
  evidence?: string;
  /** 설치본처럼 지금 코드가 아닌 것을 점검했을 때 그 커밋 */
  codeCommit?: string;
}
class Blocked extends Error {}

// ── 도우미 ──

function sh(command: string, args: string[], env: Record<string, string> = {}) {
  const res = spawnSync(command, args, {
    encoding: 'utf8',
    env: { ...process.env, ...env },
    maxBuffer: 1 << 28,
  });
  if (res.error && 'code' in res.error && res.error.code === 'ENOENT')
    throw new Blocked(`${command} 없음`);
  if (res.error) throw res.error;
  const name = `${command.split('/').at(-1)}-${args.find((a) => /^[a-z]/.test(a)) ?? ''}`;
  writeFileSync(join(DATA, `${name.replaceAll(/[^\w.-]/g, '_')}.log`), res.stdout + res.stderr);
  return { code: res.status ?? -1, out: res.stdout, err: res.stderr, all: res.stdout + res.stderr };
}
/** 성공해야만 하는 명령 */
function must(command: string, ...args: string[]) {
  const res = sh(command, args);
  if (res.code !== 0)
    throw new Error(`${command} ${args.join(' ')} → ${res.code}\n${res.all.slice(-800)}`);
  return res.out.trim();
}
const readJson = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const once = <T>(make: () => T) => {
  let value: { v: T } | undefined;
  return () => (value ??= { v: make() }).v;
};
const pass = (ok: boolean): Verdict => (ok ? 'PASS' : 'FAIL');
const releaseEnv = (text: string, key: string) =>
  new RegExp(`^${key}=(\\w+)$`, 'm').exec(text)?.[1];

const codeCommit = must('scripts/code-commit.sh');
const register = z
  .object({
    judgements: z.array(
      z.object({
        tool: z.literal('zap'),
        rule: z.string(),
        /** 확인한 곳("POST /api/… [항목]"). 있으면 다른 곳에서 나온 같은 경보는 판단하지 않은 것이다. */
        only: z.array(z.string()).optional(),
        verdict: z.enum(['PASS', 'ACCEPTED_RISK']),
        reason: z.string(),
      }),
    ),
  })
  .and(trustRegister)
  .parse(readJson('docs/security/register.json'));

/** 지금 코드로 만든 설치 묶음을 푼 폴더 */
const bundle = once(() => {
  const tarball = `dist/itoc-${readFileSync('VERSION', 'utf8').trim()}.tar.gz`;
  const of = () =>
    existsSync(tarball) &&
    releaseEnv(
      sh('tar', ['-xOzf', tarball, '--wildcards', '*/release.env']).out,
      'ITOC_CODE_COMMIT',
    );
  if (of() !== codeCommit) {
    const res = sh('scripts/release/build.sh', [], { ITOC_ALLOW_REPORT_CHANGES: '1' });
    if (res.code !== 0) throw new Error(res.all.slice(-800));
  }
  if (of() !== codeCommit) throw new Error('묶음의 코드가 지금 코드와 다릅니다.');
  const dir = join(DATA, 'bundle');
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir);
  must('tar', '-xzf', tarball, '-C', dir, '--strip-components=1');
  return { dir, tarball };
});

/** 설치본의 커밋. 점검과 관계있는 파일이 그 뒤 바뀌지 않았으면 지금 코드의 결과로 본다. */
function installed(...paths: string[]) {
  const file = `${INSTALLED}/release.env`;
  if (!existsSync(file)) throw new Blocked('운영이 설치되어 있지 않음');
  const env = readFileSync(file, 'utf8');
  const commit = releaseEnv(env, 'ITOC_COMMIT') ?? '';
  // 설치본의 코드 커밋(예전 묶음에는 없어 빌드 커밋을 쓴다). 점검한 대상이 설치본이므로 도장은 지금 코드가 아니라 이것이다.
  const installedCode = releaseEnv(env, 'ITOC_CODE_COMMIT') ?? commit;
  // 점검과 관련된 파일이 설치본 이후 바뀌지 않았다면 지금 코드의 결과로도 본다. 파일을 지정하지 않으면 그렇게 보지 않는다.
  const same =
    paths.length > 0 &&
    sh('git', ['diff', '--quiet', commit, codeCommit, '--', ...paths]).code === 0;
  return { commit, codeCommit: same ? codeCommit : installedCode };
}

const vitest = once(() => {
  const file = join(DATA, 'vitest.json');
  rmSync(file, { force: true });
  sh('pnpm', ['vitest', 'run', '--reporter=json', `--outputFile=${file}`]);
  const report = readJson(file) as {
    testResults: { assertionResults: { fullName: string; status: string }[] }[];
  };
  return report.testResults.flatMap((f) => f.assertionResults);
});
/** 이름에 이 글이 든 테스트가 모두 통과했는지. 하나도 못 찾은 글이 있으면(이름이 바뀌면) 실패다. */
function tests(...names: string[]): Result {
  const all = vitest();
  const missing = names.filter((n) => !all.some((t) => t.fullName.includes(n)));
  const chosen = all.filter((t) => names.some((n) => t.fullName.includes(n)));
  const failed = chosen.filter((t) => t.status !== 'passed');
  const { version } = readJson('node_modules/vitest/package.json') as { version: string };
  return {
    tool: `Vitest ${version}`,
    verdict: pass(missing.length === 0 && failed.length === 0),
    result: {
      ko: `자동 테스트 ${chosen.length}개 중 ${chosen.length - failed.length}개 통과${missing.length ? `, 찾지 못한 검사 ${missing.length}개` : ''}`,
      en: `${chosen.length - failed.length} of ${chosen.length} automated tests passed${missing.length ? `, ${missing.length} expected tests not found` : ''}`,
    },
    evidence: [
      ...chosen.map((t) => `${t.status}  ${t.fullName}`),
      ...missing.map((m) => `없음  ${m}`),
    ].join('\n'),
  };
}

const rootChecks = () => {
  const file = join(DATA, 'root-checks.json');
  if (!existsSync(file)) return null;
  const { data } = z
    .object({
      at: z.iso.datetime(),
      installed: z.string(),
      attachments: z.object({
        files: z.number(),
        scanned: z.number(),
        infected: z.number(),
        unchecked: z.number(),
      }),
      backup: z.object({ ageHours: z.number(), looseFiles: z.number(), restoreExit: z.number() }),
    })
    .safeParse(readJson(file));
  if (!data) return null; // 이전 버전의 결과
  // 지금 설치된 릴리스에서 일주일 안에 실행한 것만 쓴다.
  const fresh = Date.now() - Date.parse(data.at) < 7 * 86_400_000;
  return fresh && data.installed === installed().commit ? data : null;
};
const needsRoot = (tool: string): Result => ({
  tool,
  verdict: 'NOT_TESTED',
  result: {
    ko: '관리자 권한이 필요한 점검이라 아직 실행하지 않았습니다.',
    en: 'Needs administrator rights and has not been run yet.',
  },
});

// ── ClamAV ──

function clam(target: string) {
  const dir = join(TOOLS, 'clamav');
  const bin = join(dir, 'usr/bin');
  if (!existsSync(join(bin, 'clamscan')))
    throw new Blocked('scripts/security/install-tools.sh 필요');
  const env = {
    LD_LIBRARY_PATH: join(dir, 'usr/lib/x86_64-linux-gnu'),
    CVD_CERTS_DIR: join(dir, 'etc/clamav/certs'),
  };
  const db = join(dir, 'db');
  mkdirSync(db, { recursive: true });
  const conf = join(DATA, 'freshclam.conf');
  writeFileSync(conf, `DatabaseDirectory ${db}\nDatabaseMirror database.clamav.net\n`);
  const update = sh(join(bin, 'freshclam'), [`--config-file=${conf}`, '--stdout'], env);
  if (update.code !== 0) throw new Error(`freshclam ${update.code}\n${update.all.slice(-500)}`);
  // 검사기가 실제로 잡아내는지 표준 시험 문자열로 먼저 확인한다.
  const probe = join(DATA, 'eicar.txt');
  writeFileSync(
    probe,
    ['X5O!P%@AP[4\\PZX54(P^)7CC)7}$', 'EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'].join(''),
  );
  const scan = (path: string) =>
    sh(
      join(bin, 'clamscan'),
      [
        `--database=${db}`,
        '--recursive',
        '--infected',
        '--max-filesize=400M',
        '--max-scansize=400M',
        path,
      ],
      env,
    );
  const detected = scan(probe).code === 1;
  rmSync(probe);
  if (!detected) throw new Error('시험 문자열을 찾지 못했습니다.');
  const { code, out } = scan(target);
  if (code > 1) throw new Error(`clamscan ${code}\n${out.slice(-500)}`);
  const field = (name: string) => new RegExp(`^${name}: *(.+)$`, 'm').exec(out)?.[1] ?? '?';
  return { field, summary: out.slice(out.indexOf('----------- SCAN')) };
}

// ── ZAP ──

const zapResult = z.object({
  serverErrors: z.array(
    z.object({ role: z.string(), where: z.string(), count: z.number(), request: z.string() }),
  ),
  codeCommit: z.string(),
  /** 로그인 실패 응답 시간(ms) */
  timing: z.object({ known: z.array(z.number()), unknown: z.array(z.number()) }),
  version: z.string(),
  roles: z.array(
    z.object({
      role: z.string(),
      requests: z.number(),
      status: z.record(z.string(), z.number()),
      alive: z.boolean(),
    }),
  ),
  alerts: z.array(
    z.object({
      pluginId: z.string(),
      alert: z.string(),
      risk: z.string(),
      confidence: z.string(),
      method: z.string(),
      url: z.string(),
      param: z.string(),
      evidence: z.string(),
    }),
  ),
});
async function zapScan(): Promise<Result> {
  const dir = join(TOOLS, 'zap');
  if (!existsSync(dir)) throw new Blocked('scripts/security/install-tools.sh 필요');
  const key = randomBytes(16).toString('hex');
  const home = join(DATA, 'zap-home');
  rmSync(home, { recursive: true, force: true });
  // ZAP(Java)이 시험 서버의 사내 CA 인증서를 믿도록 CA를 넣은 신뢰 저장소를 만든다.
  const tls = join(ROOT, '.data/preview');
  mkdirSync(join(tls, 'opt/itoc'), { recursive: true }); // 새로 받은 저장소에는 아직 없다.
  must('bash', '-c', `ITOC_PREFIX='${tls}' bash deploy/make-cert.sh >/dev/null`);
  const store = join(DATA, 'zap-truststore.jks');
  rmSync(store, { force: true });
  must('cp', join(TOOLS, 'jre/lib/security/cacerts'), store);
  must(
    join(TOOLS, 'jre/bin/keytool'),
    '-importcert',
    '-noprompt',
    '-alias',
    'itoc-test',
    '-file',
    join(tls, 'etc/itoc/tls/ca.crt'),
    '-keystore',
    store,
    '-storepass',
    'changeit',
  );
  const proxy = 'http://127.0.0.1:8090';
  const out = join(DATA, 'zap.json');
  rmSync(out, { force: true });
  // -silent: ZAP이 업데이트 확인 등으로 외부에 접속하지 않는다.
  // API 키를 명령줄에 쓰면 ps로 다른 사용자에게 보인다. 나만 읽을 수 있는 파일로 넘기고 끝나면 지운다.
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const configFile = join(DATA, 'zap-config.properties');
  writeFileSync(configFile, `api.key=${key}\n`, { mode: 0o600 });
  const zap: ChildProcess = spawn(
    join(dir, 'zap.sh'),
    [
      '-Xmx2g', // 1g에서는 세 번째 역할에서 메모리 98%가 되어 ZAP이 스스로 꺼졌다.
      '-daemon',
      '-silent',
      '-dir',
      home,
      '-host',
      '127.0.0.1',
      '-port',
      '8090',
      '-configfile',
      configFile,
    ],
    {
      env: {
        ...process.env,
        PATH: `${join(TOOLS, 'jre/bin')}:${process.env.PATH}`,
        JAVA_TOOL_OPTIONS: `-Djavax.net.ssl.trustStore=${store} -Djavax.net.ssl.trustStorePassword=changeit`,
      },
      stdio: 'ignore',
      detached: true,
    },
  );
  try {
    for (let i = 0; ; i++) {
      const up = await fetch(`${proxy}/JSON/core/view/version/?apikey=${key}`).catch(() => null);
      if (up?.ok) break;
      if (i > 90) throw new Error('ZAP이 켜지지 않습니다.');
      await new Promise((r) => setTimeout(r, 1_000));
    }
    const env = {
      ITOC_ZAP: proxy,
      ITOC_ZAP_KEY: key,
      ITOC_ZAP_OUT: out,
      ITOC_ZAP_COMMIT: codeCommit,
    };
    const run = sh('pnpm', ['playwright', 'test', '--project=dast'], env);
    if (run.code !== 0) throw new Error(`playwright ${run.code}\n${run.all.slice(-1_500)}`);
  } finally {
    if (zap.pid) process.kill(-zap.pid);
    rmSync(configFile, { force: true });
  }
  const { version, roles, alerts, serverErrors } = zapResult.parse(readJson(out));
  return gradeZap(version, roles, alerts, serverErrors);
}
function gradeZap(
  version: string,
  roles: z.infer<typeof zapResult>['roles'],
  alerts: z.infer<typeof zapResult>['alerts'],
  serverErrors: z.infer<typeof zapResult>['serverErrors'],
): Result {
  // 경보의 evidence(응답에서 찾은 값)에는 세션 쿠키 같은 것이 들어 있을 수 있어 공개 요약에 쓰지 않는다. 전체는 .data/security/zap.json에만 있다.
  const kinds = new Map<string, { risk: string; name: string; urls: Set<string> }>();
  for (const a of alerts) {
    const kind = kinds.get(a.pluginId) ?? {
      risk: a.risk,
      name: a.alert,
      urls: new Set(),
    };
    kind.urls.add(
      `${a.method} ${new URL(a.url).pathname.replaceAll(/\/\d+/g, '/:id')}${a.param ? ` [${a.param}]` : ''}`,
    );
    kinds.set(a.pluginId, kind);
  }
  const of = (risk: string) => [...kinds].filter(([, k]) => k.risk === risk);
  const judged = (id: string) =>
    register.judgements.find(
      (j) =>
        j.rule === id &&
        (!j.only || [...(kinds.get(id)?.urls ?? [])].every((url) => j.only?.includes(url))),
    );
  const serious = [...of('High'), ...of('Medium')];
  const open = serious.filter(([id]) => !judged(id));
  // 세션이 끊겼거나(401) 대부분 속도 제한에 막혔으면 그 역할은 점검한 것이 아니다.
  const share = (r: (typeof roles)[number], ...codes: string[]) =>
    codes.reduce((n, c) => n + (r.status[c] ?? 0), 0) / Math.max(r.requests, 1);
  const shallow = roles.filter(
    (r) => !r.alive || r.requests < 500 || share(r, '401') > 0.3 || share(r, '401', '429') > 0.5,
  );
  const errorCount = serverErrors.reduce((n, e) => n + e.count, 0);
  const verdict: Verdict =
    errorCount > 0 || open.length > 0
      ? 'FAIL'
      : shallow.length > 0
        ? 'NOT_TESTED'
        : serious.some(([id]) => judged(id)?.verdict === 'ACCEPTED_RISK')
          ? 'ACCEPTED_RISK'
          : 'PASS';
  const total = roles.reduce((n, r) => n + r.requests, 0);
  const limited = roles.reduce((n, r) => n + (r.status['429'] ?? 0), 0);
  const n = { high: of('High').length, medium: of('Medium').length, low: of('Low').length };
  return {
    tool: `OWASP ZAP ${version}`,
    verdict,
    result: {
      ko: `직원·담당자·팀장·관리자 ${roles.length}개 역할로 요청 ${total.toLocaleString('en')}건. High ${n.high}종, Medium ${n.medium}종(판단 전 ${open.length}종), Low ${n.low}종. 서버 처리 오류(5xx) ${errorCount}건. 속도 제한(429)에 막힌 요청 ${Math.round((limited / total) * 100)}%`,
      en: `${total.toLocaleString('en')} requests as ${roles.length} roles (employee, agent, lead, admin). High ${n.high}, Medium ${n.medium} (${open.length} unreviewed), Low ${n.low} alert types. ${errorCount} unhandled server errors (5xx). ${Math.round((limited / total) * 100)}% of requests were stopped by rate limits`,
    },
    evidence: [
      ...roles.map(
        (r) =>
          `${r.role}: 요청 ${r.requests}, 응답 ${JSON.stringify(r.status)}, 세션 유지 ${r.alive}`,
      ),
      '',
      ...serverErrors.map((e) => {
        // 쿠키 같은 헤더는 남기지 않고 요청 줄과 본문만 남긴다.
        const [head = '', ...rest] = e.request.split('\r\n\r\n');
        return `서버 오류 ${e.where} ×${e.count} (${e.role})\n    ${head.split('\r\n')[0]}\n    본문: ${rest.join('').slice(0, 300)}`;
      }),
      '',
      ...['High', 'Medium', 'Low', 'Informational'].flatMap((risk) =>
        of(risk).map(
          ([id, k]) =>
            `${risk} ${id} ${k.name} — ${k.urls.size}곳, 예: ${[...k.urls].slice(0, 3).join(', ')}${judged(id) ? `\n    판단: ${judged(id)?.reason}` : ''}`,
        ),
      ),
    ].join('\n'),
  };
}

// ── 분야 ──

const TLS = ['-servername', 'localhost', '-connect', '127.0.0.1:443'];
interface Step {
  key: string;
  name: Text;
  run: () => Result | Promise<Result>;
}
const CHECKS: { id: string; name: Text; steps: Step[] }[] = [
  {
    id: '01',
    name: { ko: '소스 코드 정적 분석', en: 'Static code analysis' },
    steps: [
      {
        key: 'semgrep',
        name: { ko: '위험한 코드 패턴', en: 'Unsafe code patterns' },
        run: () => {
          const rules = [
            'typescript',
            'react',
            'nodejs',
            'security-audit',
            'secrets',
            'sql-injection',
          ];
          const { out } = sh('semgrep', [
            'scan',
            '--metrics=off',
            '--json',
            '--quiet',
            ...rules.flatMap((r) => ['--config', `p/${r}`]),
          ]);
          const r = JSON.parse(out) as {
            version: string;
            results: { check_id: string; path: string; start: { line: number } }[];
            errors: { level: string; message?: string }[];
            paths: { scanned: string[] };
          };
          const errors = r.errors.filter((e) => e.level === 'error').length;
          return {
            tool: `Semgrep ${r.version}`,
            verdict: pass(r.results.length === 0 && errors === 0 && r.paths.scanned.length > 100),
            result: {
              ko: `파일 ${r.paths.scanned.length}개에서 ${r.results.length}건${errors ? `, 분석 오류 ${errors}건` : ''}`,
              en: `${r.results.length} findings in ${r.paths.scanned.length} files${errors ? `, ${errors} scan errors` : ''}`,
            },
            evidence: [
              `규칙: ${rules.map((x) => `p/${x}`).join(' ')}`,
              ...r.results.map((f) => `${f.check_id} ${f.path}:${f.start.line}`),
              ...r.errors.map((e) => `${e.level}: ${e.message?.slice(0, 200)}`),
            ].join('\n'),
          };
        },
      },
    ],
  },
  {
    id: '02',
    name: { ko: '외부 패키지 취약점', en: 'Dependency vulnerabilities' },
    steps: [
      {
        key: 'pnpm-audit',
        name: { ko: '운영 패키지', en: 'Production packages' },
        run: () => {
          const { out } = sh('pnpm', ['audit', '--prod', '--json']);
          const v = (JSON.parse(out) as { metadata: { vulnerabilities: Record<string, number> } })
            .metadata.vulnerabilities;
          const total = Object.values(v).reduce((a, b) => a + b, 0);
          return {
            tool: `pnpm audit ${must('pnpm', '--version')}`,
            verdict: pass(!v.high && !v.critical),
            result: {
              ko: `${total}건 (Critical ${v.critical}, High ${v.high})`,
              en: `${total} found (critical ${v.critical}, high ${v.high})`,
            },
            evidence: JSON.stringify(v),
          };
        },
      },
      {
        key: 'osv',
        name: {
          ko: '개발 도구를 포함한 전체 패키지',
          en: 'All packages, including development tools',
        },
        run: () => {
          const { code, out } = sh('osv-scanner', [
            'scan',
            'source',
            '--format=json',
            '--all-packages',
            '--lockfile=pnpm-lock.yaml',
          ]);
          if (code > 1) throw new Error(`osv-scanner ${code}`);
          const r = JSON.parse(out) as {
            results: {
              packages: {
                package: { name: string; version: string };
                groups?: { ids: string[]; max_severity: string }[];
              }[];
            }[];
          };
          const packages = r.results.flatMap((x) => x.packages);
          const found = packages.flatMap((p) =>
            (p.groups ?? []).map((g) => ({
              name: `${p.package.name}@${p.package.version}`,
              id: g.ids.join(','),
              score: Number(g.max_severity) || 10,
            })),
          );
          const high = found.filter((f) => f.score >= 7).length;
          return {
            tool: `OSV-Scanner ${/version: (\S+)/.exec(sh('osv-scanner', ['--version']).all)?.[1]}`,
            verdict: pass(high === 0 && packages.length > 100),
            result: {
              ko: `패키지 ${packages.length}개에서 ${found.length}건 (High 이상 ${high})`,
              en: `${found.length} found in ${packages.length} packages (${high} high or above)`,
            },
            evidence:
              found.map((f) => `${f.score} ${f.name} ${f.id}`).join('\n') ||
              `패키지 ${packages.length}개, 0건`,
          };
        },
      },
    ],
  },
  {
    id: '03',
    name: { ko: '비밀정보 유출', en: 'Leaked secrets' },
    steps: [
      {
        key: 'gitleaks-history',
        name: { ko: '저장소 전체 이력', en: 'Full repository history' },
        run: () =>
          gitleaks(
            ['git', '.'],
            Number(must('git', 'rev-list', '--count', 'HEAD')),
            '커밋',
            'commits',
          ),
      },
      {
        key: 'gitleaks-bundle',
        name: { ko: '설치 묶음', en: 'Release bundle' },
        run: () => {
          const { dir } = bundle();
          return gitleaks(
            ['dir', dir],
            Number(must('bash', '-c', `find ${dir} -type f | wc -l`)),
            '파일',
            'files',
          );
        },
      },
    ],
  },
  {
    id: '04',
    name: { ko: '실행 중인 서비스 공격 시험', en: 'Dynamic attack testing' },
    steps: [
      {
        key: 'zap',
        name: { ko: '역할별 능동 점검 (시험 서버)', en: 'Active scan per role (test server)' },
        run: zapScan,
      },
    ],
  },
  {
    id: '05',
    name: { ko: '악성코드', en: 'Malware' },
    steps: [
      {
        key: 'clamav-bundle',
        name: { ko: '설치 묶음', en: 'Release bundle' },
        run: () => {
          const { field, summary } = clam(bundle().dir);
          const infected = Number(field('Infected files'));
          const files = Number(field('Scanned files'));
          return {
            tool: `ClamAV ${field('Engine version')}`,
            verdict: pass(infected === 0 && files > 1_000),
            result: {
              ko: `파일 ${files.toLocaleString('en')}개 중 감염 ${infected}개 (서명 ${Number(field('Known viruses')).toLocaleString('en')}개)`,
              en: `${infected} infected of ${files.toLocaleString('en')} files (${Number(field('Known viruses')).toLocaleString('en')} signatures)`,
            },
            evidence: summary,
          };
        },
      },
      {
        key: 'clamav-attachments',
        name: { ko: '운영에 올라온 첨부 파일', en: 'Uploaded attachments in production' },
        run: () => {
          const data = rootChecks();
          if (!data) return needsRoot('ClamAV');
          const { files, scanned, infected, unchecked } = data.attachments;
          return {
            tool: 'ClamAV',
            // 읽지 못해 건너뛴 파일이 있으면 감염 0건이어도 통과가 아니다.
            verdict: pass(infected === 0 && scanned >= files),
            result: {
              ko: `파일 ${scanned}개 중 감염 ${infected}개, 암호나 크기 때문에 속을 다 보지 못한 것 ${unchecked}개`,
              en: `${infected} infected of ${scanned} files; ${unchecked} not fully inspected (encrypted or over limits)`,
            },
            evidence: JSON.stringify(data.attachments),
          };
        },
      },
    ],
  },
  {
    id: '06',
    name: { ko: '네트워크 통신', en: 'Network traffic' },
    steps: [
      {
        key: 'browser-requests',
        name: {
          ko: '화면의 외부 접속과 보안 정책(CSP) 위반',
          en: 'External requests and CSP violations from the UI',
        },
        run: () => {
          const file = 'test-results/ui-audit.ndjson';
          rmSync(file, { force: true });
          const { code } = sh('pnpm', ['ui:audit']);
          const rows = readFileSync(file, 'utf8')
            .trim()
            .split('\n')
            .map(
              (l) =>
                JSON.parse(l) as {
                  route: string;
                  role: string;
                  visits: number;
                  problems: [string, string[]][];
                },
            );
          const problems = rows.flatMap((r) =>
            r.problems.map(([p]) => `${r.route} ${r.role}: ${p}`),
          );
          const visits = rows.reduce((n, r) => n + r.visits, 0);
          const { version } = readJson('node_modules/@playwright/test/package.json') as {
            version: string;
          };
          return {
            tool: `Playwright ${version} (pnpm ui:audit)`,
            verdict: pass(code === 0 && problems.length === 0),
            result: {
              ko: `화면 ${visits}회 방문, 외부 접속·CSP 위반을 포함한 문제 ${problems.length}건`,
              en: `${visits} page visits, ${problems.length} problems including external requests and CSP violations`,
            },
            evidence: [
              `라우트 ${new Set(rows.map((r) => r.route)).size}개, 화면·역할 조합 ${rows.length}개, ${visits}회`,
              ...problems,
            ].join('\n'),
          };
        },
      },
      {
        key: 'ports',
        name: { ko: '운영 서버가 외부에 연 포트', en: 'Ports open to the network in production' },
        run: () => {
          const { codeCommit: at } = installed('deploy');
          const open = [
            ...new Set(
              must('ss', '-ltnH')
                .split('\n')
                .map((l) => l.trim().split(/\s+/)[3] ?? '')
                .filter((a) => !/^(127\.|\[::1\])/.test(a))
                .map((a) => Number(a.split(':').at(-1))),
            ),
          ].toSorted((a, b) => a - b);
          const extra = open.filter((p) => ![22, 80, 443].includes(p));
          return {
            tool: 'ss',
            codeCommit: at,
            verdict: pass(extra.length === 0 && open.includes(443)),
            result: {
              ko: `${open.join(', ')} (허용: 22, 80, 443). API와 DB는 서버 안에서만 열림`,
              en: `${open.join(', ')} (allowed: 22, 80, 443). The API and database listen locally only`,
            },
            evidence: `열린 포트: ${open.join(', ')}`,
          };
        },
      },
    ],
  },
  {
    id: '07',
    name: { ko: '서비스 격리', en: 'Service isolation' },
    steps: [
      {
        key: 'systemd',
        name: { ko: '운영 API 프로세스의 권한', en: 'Privileges of the production API process' },
        run: () => {
          const { commit, codeCommit: at } = installed('deploy/systemd');
          const score = Number(
            /exposure level for \S+: ([\d.]+)/.exec(
              must('systemd-analyze', 'security', 'itoc-api', '--no-pager'),
            )?.[1],
          );
          const prop = (name: string) =>
            must('systemctl', 'show', 'itoc-api', '-p', name, '--value');
          const status = readFileSync(`/proc/${prop('MainPID')}/status`, 'utf8');
          const of = (name: string) =>
            new RegExp(`^${name}:\\s+(\\S+)`, 'm').exec(status)?.[1] ?? '';
          const writable = prop('ReadWritePaths');
          const ok =
            Number(of('Uid')) > 0 &&
            /^0+$/.test(of('CapEff')) &&
            of('NoNewPrivs') === '1' &&
            prop('ProtectSystem') === 'strict' &&
            writable === '/var/lib/itoc/attachments' &&
            score < 5;
          return {
            tool: `systemd-analyze ${/^systemd (\d+)/.exec(must('systemctl', '--version'))?.[1]}`,
            codeCommit: at,
            verdict: pass(ok),
            result: {
              ko: `노출 점수 ${score}/10(낮을수록 좋음). root 아님, 특권 없음, 쓰기는 첨부 폴더만`,
              en: `Exposure score ${score}/10 (lower is better). Not root, no capabilities, writes only to the attachment folder`,
            },
            evidence: `설치본 ${commit}\n노출 점수 ${score}\nroot 아님 ${Number(of('Uid')) > 0}, CapEff ${of('CapEff')}, NoNewPrivs ${of('NoNewPrivs')}, ProtectSystem ${prop('ProtectSystem')}`,
          };
        },
      },
    ],
  },
  {
    id: '08',
    name: { ko: '파일 무결성', en: 'File integrity' },
    steps: [
      {
        key: 'bundle-hash',
        name: { ko: '설치 묶음', en: 'Release bundle' },
        run: () => {
          const { dir } = bundle();
          const archive = sh('bash', ['-c', 'cd dist && sha256sum --check --strict SHA256SUMS']);
          return hashes(dir, archive.code === 0);
        },
      },
      {
        key: 'installed-hash',
        name: { ko: '운영에 설치된 파일', en: 'Files installed in production' },
        run: () => {
          const { commit, codeCommit: at } = installed();
          const r = hashes(INSTALLED, true);
          return {
            ...r,
            codeCommit: at,
            result: {
              ko: `${r.result.ko} (설치본 ${commit})`,
              en: `${r.result.en} (installed ${commit})`,
            },
          };
        },
      },
    ],
  },
  {
    id: '09',
    name: { ko: '입력 검증', en: 'Input validation' },
    steps: [
      {
        key: 'input',
        name: {
          ko: '잘못된 값·수식·검색 특수문자',
          en: 'Malformed values, formulas, search wildcards',
        },
        run: () =>
          tests(
            '검증 실패는 필드 위치를',
            '깨진 JSON은',
            '예상 못 한 오류는 내부 메시지를 숨긴',
            '잘못된 값은 거부한다',
            '수식으로 시작하는 값은 무력화한다',
            '제목은 수식이 아닌 문자열',
            '% 같은 문자는 글자로 찾는다',
            '잘못된 기간과 없는 조건을 거부한다',
            '겹치는 대역과 잘못된 주소를 막는다',
          ),
      },
    ],
  },
  {
    id: '10',
    name: { ko: '접근 통제', en: 'Access control' },
    steps: [
      {
        key: 'authz',
        name: { ko: '역할별 권한표와 모든 API 주소', en: 'Permission matrix and every API route' },
        run: () => tests('권한 매트릭스', '등록된 모든 라우트'),
      },
    ],
  },
  {
    id: '11',
    name: { ko: '다른 사람의 자료 접근', en: 'Access to other people’s records' },
    steps: [
      {
        key: 'rows',
        name: {
          ko: '남의 요청·첨부·실적·민감 요청',
          en: 'Other requests, attachments, results, sensitive requests',
        },
        run: () =>
          tests(
            '요청번호만으로는 조회',
            '민감 요청은 배정된 담당자와',
            '볼 수 없는 민감 요청의 첨부',
            '본인 첨부는 올리고 받을 수 있지만',
            '틀린 코드와 없는 번호를 같은 오류로',
            '배정받지 않은 민감 요청이 집계에서',
            '담당자는 본인 실적만',
          ),
      },
    ],
  },
  {
    id: '12',
    name: { ko: '파일 올리기', en: 'File uploads' },
    steps: [
      {
        key: 'upload',
        name: { ko: '종류 위조·크기·경로 조작', en: 'Forged types, size, path tricks' },
        run: () => tests('첨부 '),
      },
    ],
  },
  {
    id: '13',
    name: { ko: '로그인과 세션', en: 'Sign-in and sessions' },
    steps: [
      {
        key: 'session',
        name: { ko: '쿠키·CSRF·잠금·만료', en: 'Cookies, CSRF, lockout, expiry' },
        run: () =>
          tests(
            '로그인 성공하면 안전한 쿠키',
            '로그인 틀린 비밀번호, 없는 아이디',
            '5회에 잠그며',
            '1분에 30회를 넘기면 429',
            '쿠키가 없거나 위조되었거나',
            'CSRF 토큰이 없거나',
            '비밀번호 변경',
          ),
      },
      {
        key: 'timing',
        name: {
          ko: '응답 시간으로 아이디를 알아낼 수 있는지',
          en: 'Whether response time reveals valid user names',
        },
        run: () => {
          const file = join(DATA, 'zap.json');
          const data = existsSync(file) ? zapResult.parse(readJson(file)) : null;
          if (data?.codeCommit !== codeCommit)
            return {
              tool: '-',
              verdict: 'NOT_TESTED',
              result: { ko: '04번과 함께 실행해야 합니다.', en: 'Runs together with check 04.' },
            };
          const median = (v: number[]) =>
            v.toSorted((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
          const [known, unknown] = [median(data.timing.known), median(data.timing.unknown)];
          const n = data.timing.known.length;
          return {
            tool: 'Node fetch',
            verdict: pass(n >= 10 && Math.abs(known - unknown) / Math.max(known, unknown) < 0.25),
            result: {
              ko: `로그인 실패 응답 중앙값: 있는 아이디 ${known.toFixed(1)}ms, 없는 아이디 ${unknown.toFixed(1)}ms (각 ${n}회, 시험 서버)`,
              en: `Median failed sign-in: existing user ${known.toFixed(1)} ms, unknown user ${unknown.toFixed(1)} ms (${n} each, test server)`,
            },
            evidence: JSON.stringify(data.timing),
          };
        },
      },
    ],
  },
  {
    id: '14',
    name: { ko: '감사 로그 보호', en: 'Audit log protection' },
    steps: [
      {
        key: 'audit',
        name: { ko: '수정·삭제 시도', en: 'Attempts to edit or delete' },
        run: () => tests('앱 계정도 소유자도 수정·삭제할 수 없다', '고치는 API는 없다'),
      },
    ],
  },
  {
    id: '15',
    name: { ko: '암호화 통신과 백업', en: 'Encryption in transit and backups' },
    steps: [
      {
        key: 'tls',
        name: { ko: '운영 HTTPS', en: 'Production HTTPS' },
        run: () => {
          const { codeCommit: at } = installed('deploy/nginx', 'deploy/make-cert.sh');
          // 이 컴퓨터의 OpenSSL이 먼저 거절하지 않도록 보안 수준을 낮춰, 서버가 거절하는지 본다.
          const accepts = (v: string) =>
            sh('openssl', ['s_client', ...TLS, `-${v}`, '-cipher', 'ALL:@SECLEVEL=0']).code === 0;
          const modern = [
            's_client',
            ...TLS,
            '-CAfile',
            '/opt/itoc/itoc-ca.crt',
            '-verify_return_error',
          ];
          const ok12 = sh('openssl', [...modern, '-tls1_2']).code === 0;
          const ok13 = sh('openssl', [...modern, '-tls1_3']).code === 0;
          const old = ['tls1', 'tls1_1'].filter(accepts);
          return {
            tool: must('openssl', 'version').split(' ').slice(0, 2).join(' '),
            codeCommit: at,
            verdict: pass(ok12 && ok13 && old.length === 0),
            result: {
              ko: 'TLS 1.2·1.3만 받고 1.0·1.1은 거절, 인증서 검증 성공',
              en: 'Accepts TLS 1.2 and 1.3 only, rejects 1.0 and 1.1; certificate verified',
            },
            evidence: `TLS1.2 ${ok12}, TLS1.3 ${ok13}, 받아들인 옛 버전: ${old.join(', ') || '없음'}`,
          };
        },
      },
      {
        key: 'backup',
        name: {
          ko: '운영 백업 파일 권한과 복원 비교',
          en: 'Production backup permissions and restore comparison',
        },
        run: () => {
          const data = rootChecks();
          if (!data) return needsRoot('restore.sh');
          const { ageHours, looseFiles, restoreExit } = data.backup;
          return {
            tool: 'restore.sh',
            verdict: pass(looseFiles === 0 && restoreExit === 0 && ageHours <= 26),
            result: {
              ko: `${ageHours}시간 전 백업을 별도 DB에 복원해 비교 ${restoreExit === 0 ? '일치' : '불일치'}, root 외에 읽을 수 있는 파일 ${looseFiles}개`,
              en: `Backup from ${ageHours} h ago restored to a separate database: ${restoreExit === 0 ? 'matches' : 'differs'}; ${looseFiles} files readable by others`,
            },
            evidence: JSON.stringify(data.backup),
          };
        },
      },
    ],
  },
];

function gitleaks(args: string[], count: number, ko: string, en: string): Result {
  const file = join(DATA, 'gitleaks.json');
  const { code, all } = sh('gitleaks', [
    ...args,
    '--config=.gitleaks.toml',
    '--redact',
    '--no-banner',
    '--report-format=json',
    `--report-path=${file}`,
  ]);
  if (code > 1) throw new Error(`gitleaks ${code}\n${all.slice(-500)}`);
  const found = readJson(file) as { RuleID: string; File: string; StartLine: number }[];
  return {
    tool: `Gitleaks ${sh('gitleaks', ['version']).out.trim()}`,
    verdict: pass(found.length === 0 && code === 0),
    result: {
      ko: `${ko} ${count.toLocaleString('en')}개에서 ${found.length}건`,
      en: `${found.length} found in ${count.toLocaleString('en')} ${en}`,
    },
    evidence:
      found
        .map((f) => `${f.RuleID} ${f.File.split('/bundle/').at(-1)}:${f.StartLine}`)
        .join('\n') || `${count}개, 0건`,
  };
}

function hashes(dir: string, archiveOk: boolean): Result {
  const { code, out } = sh('bash', [
    '-c',
    `cd '${dir}' && LC_ALL=C sha256sum --check --strict SHA256SUMS`,
  ]);
  const lines = out.trim().split('\n');
  const bad = lines.filter((l) => !l.endsWith(': OK'));
  // 목록에 없는 파일이 섞여 있어도 잡는다.
  const files = Number(must('bash', '-c', `find '${dir}/' -type f ! -name SHA256SUMS | wc -l`));
  return {
    tool: 'sha256sum',
    verdict: pass(code === 0 && archiveOk && files === lines.length),
    result: {
      ko: `파일 ${lines.length.toLocaleString('en')}개 중 불일치 ${bad.length}개, 목록에 없는 파일 ${files - lines.length}개`,
      en: `${bad.length} mismatches in ${lines.length.toLocaleString('en')} files, ${files - lines.length} unlisted files`,
    },
    evidence: [`${lines.length}개 확인, 불일치 ${bad.length}`, ...bad.slice(0, 20)].join('\n'),
  };
}

// ── 실행 ──

/** 공개 저장소에 남기므로 사용자 경로·호스트·IP를 지운다. */
function scrub(text: string) {
  const ips = Object.values(networkInterfaces()).flatMap((n) => n?.map((i) => i.address) ?? []);
  let clean = text;
  for (const [from, to] of [
    [ROOT, '<저장소>'],
    [homedir(), '<홈>'],
    [hostname(), '<서버>'],
    ...ips.filter((ip) => ip !== '127.0.0.1' && ip !== '::1').map((ip) => [ip, '<IP>']),
  ])
    if (from && to) clean = clean.replaceAll(from, to);
  return clean;
}

const args = process.argv.slice(2);
const reportOnly = args[0] === 'report';
const chosen = new Set(reportOnly ? [] : args.length ? args : CHECKS.map((c) => c.id));
const unknown = [...chosen].filter((id) => !CHECKS.some((c) => c.id === id));
if (unknown.length) throw new Error(`없는 번호: ${unknown.join(', ')} (01~15)`);
if (!reportOnly) {
  // 커밋하지 않은 코드를 점검하면 결과에 적은 커밋이 거짓이 된다. 문서와 점검 결과 파일은 괜찮다.
  const dirty = must(
    'git',
    'status',
    '--porcelain',
    '--',
    '.',
    ':(exclude)docs',
    ':(exclude,glob)**/*.md',
    `:(exclude)${REPORT}`,
  );
  if (dirty) throw new Error(`커밋하지 않은 변경이 있습니다.\n${dirty}`);
}

const previous: TrustReport | null = existsSync(REPORT)
  ? trustReport.parse(readJson(REPORT))
  : null;
const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const evidenceDir = `docs/evidence/${today}`;
const checks: TrustReport['checks'] = [];
for (const check of CHECKS) {
  const old = previous?.checks.find((c) => c.id === check.id);
  const steps: TrustReport['checks'][number]['steps'] = [];
  for (const step of check.steps) {
    const base = { key: step.key, name: step.name };
    if (!chosen.has(check.id)) {
      const kept = old?.steps.find((s) => s.key === step.key);
      steps.push(
        kept
          ? { ...kept, ...base }
          : {
              ...base,
              tool: '-',
              verdict: 'NOT_TESTED',
              result: { ko: '아직 실행하지 않았습니다.', en: 'Not run yet.' },
              codeCommit: null,
              date: null,
            },
      );
      continue;
    }
    say(`▶ ${check.id} ${step.name.ko}`);
    let r: Result;
    try {
      r = await step.run();
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err);
      say(why);
      r =
        err instanceof Blocked
          ? {
              tool: '-',
              verdict: 'BLOCKED',
              result: {
                ko: '필요한 도구나 환경이 없어 실행하지 못했습니다.',
                en: 'A required tool or environment is missing.',
              },
              evidence: why,
            }
          : {
              tool: '-',
              verdict: 'FAIL',
              result: {
                ko: '실행 중 오류가 나서 결과를 얻지 못했습니다.',
                en: 'The check stopped with an error.',
              },
              evidence: why,
            };
    }
    const ran = r.verdict !== 'NOT_TESTED' && r.verdict !== 'BLOCKED';
    steps.push({
      ...base,
      tool: r.tool,
      verdict: r.verdict,
      result: r.result,
      codeCommit: ran ? (r.codeCommit ?? codeCommit) : null,
      date: ran ? today : null,
    });
    say(`  ${r.verdict} — ${r.result.ko}`);
    if (r.evidence) {
      mkdirSync(evidenceDir, { recursive: true });
      writeFileSync(
        `${evidenceDir}/${check.id}-${step.key}.txt`,
        scrub(
          `${check.id} ${step.name.ko}\n${r.verdict} · ${r.tool} · 코드 ${r.codeCommit ?? codeCommit} · ${today}\n\n${r.evidence.trim()}\n`,
        ),
      );
    }
  }
  checks.push(expire({ id: check.id, name: check.name, steps }, codeCommit));
}

const memory = (totalmem() / 2 ** 30).toFixed(1);
const os =
  /^PRETTY_NAME="?([^"\n]+)/m.exec(readFileSync('/etc/os-release', 'utf8'))?.[1] ?? 'Linux';
const place = existsSync('/run/systemd/system')
  ? { ko: '개발 VM', en: 'Development VM' }
  : { ko: '임시 시험 컨테이너', en: 'Temporary test container' };
const report = trustReport.parse({
  ...register,
  version: readFileSync('VERSION', 'utf8').trim(),
  codeCommit,
  generatedAt: new Date().toISOString(),
  environment: {
    ko: `${place.ko}(${cpus().length} vCPU, RAM ${memory}GB, ${os}), 예시 데이터`,
    en: `${place.en} (${cpus().length} vCPU, ${memory} GB RAM, ${os}), sample data`,
  },
  checks,
} satisfies z.input<typeof trustReport>);
const style = readJson('.prettierrc.json') as object;
writeFileSync(REPORT, await format(JSON.stringify(report), { ...style, parser: 'json' }));
writeFileSync('docs/SECURITY_AND_TRUST.md', renderDoc(report));
for (const path of [
  REPORT,
  'docs/SECURITY_AND_TRUST.md',
  ...(existsSync('docs/evidence') ? ['docs/evidence'] : []),
]) {
  const leak = sh('gitleaks', ['dir', path, '--redact', '--no-banner']);
  if (leak.code !== 0)
    throw new Error(`${path}에 비밀정보로 보이는 값이 있습니다. 커밋하지 마세요.`);
}
const bad = checks
  .flatMap((c) => c.steps.map((s) => ({ ...s, id: c.id })))
  .filter((s) => s.verdict !== 'PASS');
say(`\n✔ ${REPORT}, docs/SECURITY_AND_TRUST.md`);
for (const s of bad) say(`  ${s.id} ${s.name.ko}: ${s.verdict}`);
if (bad.some((s) => s.verdict === 'FAIL')) process.exitCode = 1;
