import { readFileSync } from 'node:fs';
import { generateDrizzleJson, generateMigration } from 'drizzle-kit/api';
import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { assertResettable } from '../src/db/guard.ts';
import * as schema from '../src/db/schema.ts';
import { testAppUrl, testOwnerUrl } from './db-urls.ts';

// 서버 로케일에 따라 메시지가 한국어로 나오므로 SQLSTATE로 비교한다.
const denied = { code: '42501' };

async function withClient<T>(url: string, run: (client: pg.Client) => Promise<T>) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

describe('마이그레이션 결과', () => {
  it('필요한 확장이 설치되어 있다', async () => {
    const { rows } = await withClient(testOwnerUrl, (c) =>
      c.query(
        `select extname from pg_extension where extname in ('btree_gist','citext','pg_trgm') order by 1`,
      ),
    );
    expect(rows.map((r) => r.extname)).toEqual(['btree_gist', 'citext', 'pg_trgm']);
  });

  it('itoc_app은 새 테이블의 데이터는 다루지만 스키마는 바꿀 수 없다', async () => {
    await withClient(testOwnerUrl, (c) => c.query('create table grant_probe (id serial, v int)'));
    try {
      await withClient(testAppUrl, async (c) => {
        await c.query('insert into grant_probe (v) values (1)');
        await c.query('update grant_probe set v = 2');
        expect((await c.query('select v from grant_probe')).rows).toEqual([{ v: 2 }]);
        await c.query('delete from grant_probe');
        await expect(c.query('drop table grant_probe')).rejects.toMatchObject(denied);
        await expect(c.query('create table nope (id int)')).rejects.toMatchObject(denied);
      });
    } finally {
      await withClient(testOwnerUrl, (c) => c.query('drop table grant_probe'));
    }
  });
});

describe('마이그레이션 기록', () => {
  const meta = (name: string) =>
    JSON.parse(
      readFileSync(new URL(`../../../db/migrations/meta/${name}.json`, import.meta.url), 'utf8'),
    );
  const snapshots = meta('_journal').entries.map(({ idx }: { idx: number }) =>
    meta(`${String(idx).padStart(4, '0')}_snapshot`),
  );
  const last = snapshots.at(-1);

  it('마이그레이션마다 스냅샷이 있고 차례로 이어진다', () => {
    const ids = snapshots.map((s: { id: string }) => s.id);
    const previous = snapshots.map((s: { prevId: string }) => s.prevId);
    expect(previous.slice(1)).toEqual(ids.slice(0, -1));
  });

  it('schema.ts와 마지막 스냅샷이 같아 db:generate가 새 변경을 만들지 않는다', async () => {
    const now = generateDrizzleJson(schema, last.id, undefined, 'snake_case');
    expect(await generateMigration(last, now)).toEqual([]);
  });

  it('스냅샷에 적힌 인덱스가 실제 DB에 모두 있다', async () => {
    const { rows } = await withClient(testOwnerUrl, (c) =>
      c.query(`select indexname from pg_indexes where schemaname = 'public'`),
    );
    const names = Object.values<{ indexes: object }>(last.tables).flatMap((t) =>
      Object.keys(t.indexes),
    );
    expect(names).toContain('notifications_unread');
    expect(rows.map((r) => r.indexname)).toEqual(expect.arrayContaining(names));
  });
});

describe('assertResettable', () => {
  it.each(['itoc_dev', 'itoc_test'])('로컬 %s는 허용한다', (database) => {
    expect(() => assertResettable(`postgresql://u:p@localhost:5432/${database}`)).not.toThrow();
  });

  it.each([
    ['운영 DB', 'postgresql://u:p@localhost:5432/itoc', /대상이 아닌 DB/],
    ['다른 DB', 'postgresql://u:p@localhost/postgres', /대상이 아닌 DB/],
    ['원격 호스트', 'postgresql://u:p@10.0.0.5/itoc_dev', /로컬 DB가 아니므로/],
    [
      '쿼리로 호스트 우회',
      'postgresql://u:p@localhost/itoc_dev?host=10.0.0.5',
      /로컬 DB가 아니므로/,
    ],
  ])('%s는 거부한다', (_name, url, message) => {
    expect(() => assertResettable(url)).toThrow(message);
  });
});
