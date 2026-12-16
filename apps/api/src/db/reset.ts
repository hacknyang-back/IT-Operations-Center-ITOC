import pg from 'pg';
import { requireEnv } from '../env.ts';
import { assertResettable } from './guard.ts';
import { runMigrations } from './migrate.ts';
import { seedFromEnv } from './seed.ts';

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
  requireEnv('SEED_PASSWORD'); // 데이터를 지우기 전에 확인한다.
  await resetDatabase(requireEnv('DATABASE_OWNER_URL'));
  process.stdout.write('개발 DB 초기화와 마이그레이션 완료\n');
  await seedFromEnv();
}
