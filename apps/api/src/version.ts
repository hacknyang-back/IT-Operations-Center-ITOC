import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);

export const VERSION = readFileSync(new URL('VERSION', root), 'utf8').trim();

/** 배포본에는 .git이 없으므로 ITOC_COMMIT으로 넘긴다. */
export const COMMIT = process.env.ITOC_COMMIT || gitCommit();

function gitCommit() {
  try {
    const args = ['rev-parse', '--short=7', 'HEAD'];
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'unknown';
  }
}
