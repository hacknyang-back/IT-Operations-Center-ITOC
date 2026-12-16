import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { LABELS } from './labels.ts';

const dir = new URL('../../apps/web/src/i18n/', import.meta.url);
const load = (locale: string, file: string): unknown =>
  JSON.parse(readFileSync(new URL(`${locale}/${file}`, dir), 'utf8'));

/** { a: { b: '{{n}}건' } } → ['a.b {{n}}'] */
function entries(value: unknown, path = ''): string[] {
  if (typeof value === 'string') {
    if (!value.trim()) throw new Error(`빈 번역: ${path}`);
    return [[path, ...(value.match(/\{\{\w+\}\}/g) ?? []).sort()].join(' ')];
  }
  return Object.entries(value as object).flatMap(([k, v]) => entries(v, path ? `${path}.${k}` : k));
}

// 영어에 빠진 키는 타입 검사가 잡는다. 여기서는 남는 키와 자리표시자까지 확인한다.
it.each(readdirSync(new URL('ko/', dir)))('%s의 한국어·영어 키와 자리표시자가 같다', (file) => {
  expect(entries(load('en', file)).sort()).toEqual(entries(load('ko', file)).sort());
});

it('공용 라벨의 한국어·영어 키가 같다', () => {
  expect(entries(LABELS.en).sort()).toEqual(entries(LABELS.ko).sort());
});

it('영어 번역에 한글이 남아 있지 않다', () => {
  expect(JSON.stringify(LABELS.en)).not.toMatch(/[가-힣]/);
  for (const file of readdirSync(new URL('en/', dir))) {
    expect(JSON.stringify(load('en', file))).not.toMatch(/[가-힣]/);
  }
});
