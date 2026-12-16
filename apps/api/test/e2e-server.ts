// Playwright가 실행한다. 개발 DB를 건드리지 않도록 itoc_test를 초기화·시드한 뒤 API를 띄운다.
import { resetDatabase } from '../src/db/reset.ts';
import { seedDatabase } from '../src/db/seed.ts';
import { requireEnv } from '../src/env.ts';
import { testAppUrl, testOwnerUrl } from './db-urls.ts';

await resetDatabase(testOwnerUrl);
await seedDatabase(testOwnerUrl, { password: requireEnv('SEED_PASSWORD') });
process.env.DATABASE_URL = testAppUrl;
await import('../src/server.ts');
