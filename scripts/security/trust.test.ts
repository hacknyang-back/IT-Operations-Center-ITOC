import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import {
  checkVerdict,
  type TrustCheck,
  trustReport,
  worstVerdict,
} from '../../packages/shared/trust.ts';
import { expire, renderDoc } from './report.ts';

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const text = { ko: '가', en: 'a' };
const step = {
  key: 'k',
  name: text,
  tool: 't',
  result: text,
  codeCommit: 'aaaaaaa',
  date: '2026-12-17',
};

it('점검 결과 파일이 형식에 맞고, 문서가 같은 내용이며, 공개하면 안 되는 값이 없다', () => {
  const raw = read('apps/web/public/security-trust.json');
  const report = trustReport.parse(JSON.parse(raw));
  expect(report.checks.map((c) => c.id)).toEqual(
    Array.from({ length: 15 }, (_, i) => String(i + 1).padStart(2, '0')),
  );
  expect(read('docs/SECURITY_AND_TRUST.md')).toBe(renderDoc(report));
  expect(raw).not.toMatch(/\/home\/|\b(10\.\d+|192\.168|172\.(1[6-9]|2\d|3[01]))\.\d+\.\d+/);
});

it('분야의 판정은 가장 나쁜 세부 판정이고, 없으면 통과가 아니다', () => {
  expect(worstVerdict(['PASS', 'NOT_TESTED', 'ACCEPTED_RISK'])).toBe('NOT_TESTED');
  expect(worstVerdict(['PASS', 'PASS'])).toBe('PASS');
  expect(worstVerdict([])).toBe('NOT_TESTED');
});

it('다른 코드에서 얻은 통과는 RETEST NEEDED가 되고, 실패와 미실행은 그대로다', () => {
  const check: TrustCheck = {
    id: '01',
    name: text,
    steps: (['PASS', 'ACCEPTED_RISK', 'FAIL', 'NOT_TESTED'] as const).map((verdict) => ({
      ...step,
      verdict,
    })),
  };
  expect(expire(check, 'aaaaaaa')).toEqual(check);
  const later = expire(check, 'bbbbbbb');
  expect(later.steps.map((s) => s.verdict)).toEqual([
    'RETEST_NEEDED',
    'RETEST_NEEDED',
    'FAIL',
    'NOT_TESTED',
  ]);
  expect(checkVerdict(later)).toBe('FAIL');
});
