import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const script = new URL('check-secrets.sh', import.meta.url).pathname;
const secret = 'sample-value-only-for-this-test';

describe('커밋 전 비밀 값 검사', () => {
  let repo: string;
  // 이 저장소의 훅과 설정이 끼어들지 않게 한다.
  const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const run = (command: string, ...args: string[]) =>
    spawnSync(command, args, { cwd: repo, env, encoding: 'utf8' });

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'itoc-secrets-'));
    run('git', 'init', '-q');
    writeFileSync(join(repo, '.env'), `SESSION_SECRET=${secret}\n`);
    writeFileSync(join(repo, '.gitignore'), '.env\n');
  });
  afterAll(() => rmSync(repo, { recursive: true }));

  const check = (content: string) => {
    writeFileSync(join(repo, 'a.txt'), content);
    run('git', 'add', 'a.txt');
    return run('bash', script);
  };

  it.each([
    ['작은 파일', 0],
    ['큰 파일', 2_000_000],
  ])('%s의 앞쪽에 있는 값도 찾고, 값은 출력하지 않는다', (_name, padding) => {
    const { status, stderr, stdout } = check(`${secret}\n${'가나다라\n'.repeat(padding / 10)}`);
    expect(status).toBe(1);
    expect(stderr).toContain('a.txt');
    expect(stderr + stdout).not.toContain(secret);
  });

  it('비밀 값이 없으면 통과한다', () => {
    expect(check('공개해도 되는 글\n').status).toBe(0);
  });
});
