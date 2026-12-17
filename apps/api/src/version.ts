import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);

export const VERSION = readFileSync(new URL('VERSION', root), 'utf8').trim();

/** 배포본에는 .git이 없으므로 release.env의 값을 쓴다. */
export const COMMIT = process.env.ITOC_COMMIT || run('git', 'rev-parse', '--short=7', 'HEAD');
/** 코드가 마지막으로 바뀐 커밋. Security & Trust 화면이 점검한 커밋과 비교한다. */
export const CODE_COMMIT = process.env.ITOC_CODE_COMMIT || run('scripts/code-commit.sh');

function run(command: string, ...args: string[]) {
  try {
    return execFileSync(command, args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}
