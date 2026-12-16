import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { requireEnv } from '../env.ts';

const migrationsFolder = new URL('../../../../db/migrations', import.meta.url).pathname;

export async function runMigrations(ownerUrl: string) {
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end();
  }
}

if (import.meta.main) {
  await runMigrations(requireEnv('DATABASE_OWNER_URL'));
  process.stdout.write('마이그레이션 완료\n');
}
