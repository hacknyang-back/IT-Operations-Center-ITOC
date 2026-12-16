import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const dir = new URL('../hacknyang-design-system/', import.meta.url);

it('디자인 시스템 원본 파일을 수정하지 않았다', () => {
  const lines = readFileSync(new URL('SHA256SUMS', dir), 'utf8').trim().split('\n');
  expect(lines.length).toBeGreaterThan(5);
  for (const line of lines) {
    const [hash, file = ''] = line.split(/\s+/);
    const actual = createHash('sha256')
      .update(readFileSync(new URL(file, dir)))
      .digest('hex');
    expect(actual, file).toBe(hash);
  }
});
