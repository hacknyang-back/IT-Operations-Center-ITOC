import { randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type Db, readSnapshot } from '../db/client.ts';
import { type CsvValue, toCsv } from './csv.ts';
import { createGate } from './gate.ts';

const prepare = createGate(2, 10);
const BATCH = 500;

/**
 * 고유 키 순서로 이어 읽는다. 느린 다운로드가 DB 연결을 점유하지 않게 파일을 먼저 완성한다.
 * 운영 Linux에서는 연 직후 경로를 지워 마지막 핸들이 닫히면(연결 중단 포함) 자동으로 사라진다.
 */
export function ledgerCsv<Row>(
  db: Db,
  header: string[],
  page: (tx: Pick<Db, 'select'>, after: string | undefined, limit: number) => Promise<Row[]>,
  key: (row: Row) => string,
  cells: (row: Row) => CsvValue[],
) {
  return prepare(async () => {
    const path = join(tmpdir(), 'itoc-' + randomUUID());
    const file = await open(path, 'wx+', 0o600);
    try {
      await unlink(path);
      const size = await readSnapshot(db, async (tx) => {
        // 트랜잭션이 재시도되면 처음부터 다시 쓴다.
        let offset = 0;
        const write = async (csv: string) => {
          const buffer = Buffer.from(csv);
          for (let pos = 0; pos < buffer.length;) {
            const { bytesWritten } = await file.write(buffer, pos, buffer.length - pos, offset);
            if (!bytesWritten) throw new Error('CSV 쓰기 실패');
            offset += bytesWritten;
            pos += bytesWritten;
          }
        };
        await write(toCsv([header]));
        let after: string | undefined;
        for (;;) {
          const rows = await page(tx, after, BATCH);
          if (rows.length) await write(toCsv(rows.map(cells), false));
          const last = rows.at(-1);
          if (!last || rows.length < BATCH) return offset;
          after = key(last);
        }
      });
      return file.createReadStream({ start: 0, end: size - 1 });
    } catch (error) {
      await file.close();
      throw error;
    }
  });
}
