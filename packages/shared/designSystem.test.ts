import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const sha256 = (url: URL) => createHash('sha256').update(readFileSync(url)).digest('hex');

it('디자인 시스템 원본 파일을 수정하지 않았다', () => {
  const dir = new URL('../hacknyang-design-system/', import.meta.url);
  const lines = readFileSync(new URL('SHA256SUMS', dir), 'utf8').trim().split('\n');
  expect(lines.length).toBeGreaterThan(5);
  for (const line of lines) {
    const [hash, file = ''] = line.split(/\s+/);
    expect(sha256(new URL(file, dir)), file).toBe(hash);
  }
});

it('공통 디자인(Shared Foundation) 원본 파일을 수정하지 않았다', () => {
  const dir = new URL('../hacknyang-shared-foundation/', import.meta.url);
  const lock = JSON.parse(readFileSync(new URL('hn-foundation.lock.json', dir), 'utf8'));
  expect(lock.version).toBe('1.3.0');
  const files = Object.entries<string>(lock.files);
  expect(files.length).toBeGreaterThan(5);
  for (const [file, hash] of files) expect(sha256(new URL(file, dir)), file).toBe(hash);
});
