import pg from 'pg';
import { describe, expect, it } from 'vitest';
import { assertResettable } from '../src/db/reset.ts';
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

describe('assertResettable', () => {
  const dev = 'postgresql://u:p@localhost:5432/itoc';

  it('로컬 개발·테스트 DB만 허용한다', () => {
    expect(() => assertResettable(dev, false)).not.toThrow();
    expect(() => assertResettable('postgresql://u:p@localhost/itoc_test', true)).not.toThrow();
  });

  it.each([
    ['운영 환경', dev, true, /운영 환경/],
    ['원격 호스트', 'postgresql://u:p@10.0.0.5/itoc', false, /로컬 DB가 아니므로/],
    [
      '쿼리로 호스트 우회',
      'postgresql://u:p@localhost/itoc?host=10.0.0.5',
      false,
      /로컬 DB가 아니므로/,
    ],
    ['다른 DB', 'postgresql://u:p@localhost/postgres', false, /대상이 아닌 DB/],
  ])('%s는 거부한다', (_name, url, isProduction, message) => {
    expect(() => assertResettable(url, isProduction)).toThrow(message);
  });
});
