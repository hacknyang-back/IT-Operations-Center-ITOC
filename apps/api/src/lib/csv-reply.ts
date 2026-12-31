import type { ReadStream } from 'node:fs';
import type { FastifyReply } from 'fastify';

/** 5,000줄을 올릴 수 있는 크기. 다른 API는 기본값(1MB)을 쓴다. */
export const IMPORT_BODY_LIMIT = 4 * 1024 * 1024;

/** 내려받기 응답. 파일 이름에 서울 날짜를 붙인다. */
export async function csvReply(
  reply: FastifyReply,
  name: string,
  csv: ReadStream,
  audit: () => Promise<void>,
) {
  try {
    await audit();
  } catch (error) {
    csv.destroy();
    throw error;
  }
  if (reply.raw.destroyed) {
    csv.destroy();
    return reply;
  }
  const day = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0, 10);
  return reply
    .header('content-type', 'text/csv; charset=utf-8')
    .header('content-disposition', `attachment; filename="itoc-${name}-${day}.csv"`)
    .header('cache-control', 'no-store')
    .send(csv);
}
