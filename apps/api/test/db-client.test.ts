import { eq, inArray, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readSnapshot } from '../src/db/client.ts';
import { departments } from '../src/db/schema.ts';
import { dbError } from '../src/lib/db-errors.ts';
import { buildTestApp } from './helpers.ts';

const app = buildTestApp();
const key = Date.now().toString(36);
let ids: number[] = [];

beforeAll(async () => {
  await app.ready();
  const rows = await app.db
    .insert(departments)
    .values(['a', 'b'].map((n) => ({ code: `DB${key}${n}`, name: `교착${key}${n}` })))
    .returning();
  ids = rows.map((r) => r.id);
});
afterAll(() => app.close());

describe('트랜잭션 재시도', () => {
  it('두 작업이 서로를 기다려 한쪽이 되돌려져도 다시 실행해 둘 다 저장한다', async () => {
    let tries = 0;
    let waiting = 0;
    let release = () => {};
    const bothLocked = new Promise<void>((resolve) => {
      release = resolve;
    });
    const rename = (order: number[], suffix: string) =>
      app.db.transaction(async (tx) => {
        tries += 1;
        for (const [n, id] of order.entries()) {
          await tx
            .update(departments)
            .set({ name: `교착${key}${id}${suffix}` })
            .where(eq(departments.id, id));
          if (n > 0) continue;
          waiting += 1;
          if (waiting === 2) release();
          await bothLocked;
        }
      });
    await Promise.all([rename(ids, 'x'), rename(ids.toReversed(), 'y')]);
    expect(tries).toBe(3);
    const rows = await app.db.select().from(departments).where(inArray(departments.id, ids));
    // 나중에 끝난 쪽이 두 행을 모두 바꾼다. 반씩 섞이지 않는다.
    expect(new Set(rows.map((r) => r.name.at(-1))).size).toBe(1);
  });

  it('다시 해도 소용없는 오류는 한 번만 실행하고 그대로 알린다', async () => {
    let tries = 0;
    const failed = await app.db
      .transaction(async (tx) => {
        tries += 1;
        await tx.insert(departments).values({ code: `DB${key}a`, name: '중복' });
      })
      .catch((err: unknown) => err);
    expect(dbError(failed).code).toBe('23505');
    expect(tries).toBe(1);
  });
});

describe('조회 중에 DB 연결이 끊기면', () => {
  it('그 조회만 실패하고 프로세스와 연결 묶음은 남는다', async () => {
    const pool = app.db.$client;
    // 연결 묶음의 크기(10)보다 많이 끊어, 끊긴 연결이 자리를 차지한 채 남지 않는지도 본다.
    for (let i = 0; i < 12; i++) {
      const cut = readSnapshot(app.db, async (tx) => {
        const [me] = await tx.select({ pid: sql<number>`pg_backend_pid()` }).from(departments);
        await app.db.execute(sql`SELECT pg_terminate_backend(${me?.pid})`);
        // 질의가 없는 사이에 끊긴 것을 연결이 알아챌 때까지 기다린다.
        await new Promise((resolve) => setTimeout(resolve, 20));
        return tx.select().from(departments).limit(1);
      });
      expect(await cut.catch((err: unknown) => err)).toBeInstanceOf(Error);
    }
    expect(pool.totalCount - pool.idleCount).toBe(0);
    expect(await readSnapshot(app.db, (tx) => tx.select().from(departments).limit(1))).toHaveLength(
      1,
    );
  });
});
