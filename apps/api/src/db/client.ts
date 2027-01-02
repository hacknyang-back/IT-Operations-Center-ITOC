import { setTimeout as wait } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import { dbError, RETRYABLE } from '../lib/db-errors.ts';
import * as schema from './schema.ts';

const MAX_ATTEMPTS = 4;

export function createDb(databaseUrl: string, onIdleError: (err: Error) => void) {
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    connectionTimeoutMillis: 3000,
    // 한 작업이 오래 잠그고 있어도, 기다리는 사람들이 연결을 모두 차지해 다른 화면까지 멈추지 않게 한다.
    lock_timeout: 5000,
  });
  // 핸들러가 없으면 DB 재시작 때 유휴 연결 오류로 프로세스가 죽는다.
  pool.on('error', onIdleError);
  const db = drizzle(pool, { schema, casing: 'snake_case' });
  // 여러 명이 동시에 저장하다 서로를 기다리면 PostgreSQL이 한쪽을 통째로 되돌린다(교착).
  // 저장된 것이 없으므로 그대로 다시 실행한다. 그래서 트랜잭션 안에서는 다시 해도 되는 일만 한다.
  const transaction = db.transaction.bind(db);
  db.transaction = async (work, config) => {
    for (let attempt = 1; ; attempt++) {
      try {
        return await transaction(work, config);
      } catch (err) {
        if (attempt === MAX_ATTEMPTS || !RETRYABLE.has(dbError(err).code ?? '')) throw err;
        await wait(Math.random() * 50 * attempt);
      }
    }
  };
  return db;
}
export type Db = ReturnType<typeof createDb>;

/**
 * 한 응답의 권한 검사, 건수와 본문은 같은 시점의 자료를 읽는다.
 * 빌린 연결에는 pool의 오류 핸들러가 없다. 여기서 받지 않으면 조회 중에 DB가 재시작할 때 프로세스가 죽는다.
 */
export async function readSnapshot<T>(db: Db, read: (tx: Pick<Db, 'select'>) => Promise<T>) {
  const client = await db.$client.connect();
  let lost: Error | undefined;
  const onError = (err: Error) => {
    lost = err;
  };
  client.on('error', onError);
  try {
    return await drizzle(client, { schema, casing: 'snake_case' }).transaction(read, {
      isolationLevel: 'repeatable read',
      accessMode: 'read only',
    });
  } finally {
    client.off('error', onError);
    client.release(lost); // 끊긴 연결은 돌려주지 않고 버린다.
  }
}
