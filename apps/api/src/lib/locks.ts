import { type SQL, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';

/**
 * 같은 key를 잡은 트랜잭션을 한 줄로 세운다. '먼저 조회하고 없으면 저장'은 동시에 하면 둘 다 통과하므로,
 * DB 제약으로 막을 수 없는 규칙은 조회하기 전에 이것을 부른다. 커밋하거나 되돌리면 저절로 풀린다.
 */
export const lockKey = (tx: Pick<Db, 'execute'>, key: string | SQL) =>
  tx.execute(sql`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`);

/** 부서와 위치. 이름이 겹치는지 보고 만드는 모든 곳(화면, CSV 가져오기)이 함께 쓴다. */
export const lockPlaces = (tx: Pick<Db, 'execute'>) => lockKey(tx, 'places');
