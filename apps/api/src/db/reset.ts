import { existsSync } from 'node:fs';
import pg from 'pg';
import { requireEnv } from '../env.ts';
import { runMigrations } from './migrate.ts';

const LOCAL_HOSTS = ['localhost', '127.0.0.1'];

/** 모든 데이터를 지워도 되는 DB인지 확인하고, 아니면 예외를 던진다. */
export function assertResettable(
  url: string,
  // 개발과 운영이 같은 VM이라 호스트·DB 이름만으로는 운영 DB를 구분할 수 없다.
  isProduction = process.env.NODE_ENV === 'production' || existsSync('/opt/itoc/current'),
) {
  const { hostname, pathname, search } = new URL(url);
  const database = pathname.slice(1);
  // ?host= 같은 쿼리 파라미터는 실제 접속 대상을 바꿀 수 있다.
  if (!LOCAL_HOSTS.includes(hostname) || search !== '') {
    throw new Error('로컬 DB가 아니므로 초기화할 수 없습니다.');
  }
  if (database === 'itoc_test') return;
  if (database !== 'itoc') throw new Error(`초기화 대상이 아닌 DB입니다: ${database}`);
  if (isProduction) throw new Error('운영 환경에서는 DB를 초기화할 수 없습니다.');
}

export async function resetDatabase(ownerUrl: string) {
  assertResettable(ownerUrl);
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query(`
      DROP SCHEMA IF EXISTS drizzle CASCADE;
      DROP SCHEMA public CASCADE;
      CREATE SCHEMA public;
    `);
  } finally {
    await client.end();
  }
  await runMigrations(ownerUrl);
}

if (import.meta.main) {
  await resetDatabase(requireEnv('DATABASE_OWNER_URL'));
  process.stdout.write('개발 DB 초기화와 마이그레이션 완료\n');
}
