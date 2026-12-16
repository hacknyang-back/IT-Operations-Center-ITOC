import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema.ts';

export function createDb(databaseUrl: string, onIdleError: (err: Error) => void) {
  const pool = new pg.Pool({ connectionString: databaseUrl, connectionTimeoutMillis: 3000 });
  // 핸들러가 없으면 DB 재시작 때 유휴 연결 오류로 프로세스가 죽는다.
  pool.on('error', onIdleError);
  return drizzle(pool, { schema, casing: 'snake_case' });
}
export type Db = ReturnType<typeof createDb>;
