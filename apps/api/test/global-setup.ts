import { resetDatabase } from '../src/db/reset.ts';
import { testOwnerUrl } from './db-urls.ts';

export default async function setup() {
  if (new URL(testOwnerUrl).pathname !== '/itoc_test') {
    throw new Error('TEST_DATABASE_URL은 itoc_test DB를 가리켜야 합니다.');
  }
  await resetDatabase(testOwnerUrl);
}
