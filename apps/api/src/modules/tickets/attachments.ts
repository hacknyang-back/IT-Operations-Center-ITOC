import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, statfs, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, MAX_ATTACHMENTS } from '@itoc/shared';
import { and, count, eq, gt, isNull, type SQL, sql, sum } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import { attachments, ticketEvents, tickets, workLogs } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { createGate } from '../../lib/gate.ts';
import { lockKey } from '../../lib/locks.ts';
import {
  type Actor,
  addEvent,
  assertEditable,
  lockTicket,
  type Recheck,
  type Tx,
} from './service.ts';

export interface AttachmentOptions {
  attachmentDir: string;
  /** 첨부 폴더가 있는 디스크에 이만큼은 남긴다. DB와 백업이 같은 디스크를 쓴다. */
  minFreeBytes?: number;
}
const GB = 1024 ** 3;

/** 로그인하지 않은 직원이 24시간 동안 올릴 수 있는 크기 */
const REQUESTER_LIMIT = { perAddress: 400 * 1024 ** 2, total: GB };

/** 파일을 메모리에 올려 검사하므로 한 번에 받는 수를 정한다. 느린 전송은 nginx가 다 받은 뒤에 넘긴다. */
const receive = createGate(4, 30);

const hex = (...signatures: string[]) => signatures.map((s) => Buffer.from(s, 'hex'));
const ZIP = hex('504b0304', '504b0506');
const OLE = hex('d0cf11e0a1b11ae1');
const SIGNATURES: Record<string, Buffer[]> = {
  png: hex('89504e470d0a1a0a'),
  jpg: hex('ffd8ff'),
  jpeg: hex('ffd8ff'),
  gif: [Buffer.from('GIF87a'), Buffer.from('GIF89a')],
  webp: [Buffer.from('RIFF')],
  pdf: [Buffer.from('%PDF-')],
  ...Object.fromEntries(['zip', 'docx', 'xlsx', 'pptx', 'hwpx'].map((ext) => [ext, ZIP])),
  ...Object.fromEntries(['doc', 'xls', 'ppt', 'hwp'].map((ext) => [ext, OLE])),
};

/** 확장자가 허용 목록에 있고 내용의 첫 바이트가 확장자와 맞으면 저장할 MIME을 돌려준다. */
function detectType(name: string, content: Buffer): string {
  const ext = extname(name).slice(1).toLowerCase();
  const mime = Object.hasOwn(ATTACHMENT_TYPES, ext) ? ATTACHMENT_TYPES[ext] : undefined;
  if (!mime) throw new AppError('FILE_TYPE_NOT_ALLOWED');
  const signatures = SIGNATURES[ext];
  const matches = signatures
    ? signatures.some((s) => content.subarray(0, s.length).equals(s)) &&
      (ext !== 'webp' || content.subarray(8, 12).toString() === 'WEBP')
    : !content.includes(0); // 텍스트 파일에는 NUL 바이트가 없다.
  if (content.length === 0 || !matches) throw new AppError('FILE_TYPE_NOT_ALLOWED');
  return mime;
}

/** 제어 문자와 경로를 뺀 표시용 이름. 저장 경로에는 쓰지 않는다. */
const cleanName = (name: string) =>
  // oxlint-disable-next-line no-control-regex -- 제어 문자를 지우는 것이 목적이다.
  basename(name.replaceAll('\\', '/')).replaceAll(/[\u0000-\u001f\u007f]/g, '');

const pathOf = (dir: string, key: string) => join(dir, key.slice(0, 2), key);

/** 요청에 실린 파일 하나를 읽는다. 한도를 넘으면 413 오류를 던진다. */
async function readFile(req: FastifyRequest) {
  if (!req.isMultipart()) throw new AppError('BAD_REQUEST');
  try {
    const file = await req.file({ limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } });
    if (!file) throw new AppError('BAD_REQUEST');
    // 이름 없이 보내면 형식과 달리 undefined가 온다. 빈 이름은 종류 검사에서 거부된다.
    const name = (file.filename as string | undefined) ?? '';
    return { name, content: await file.toBuffer() };
  } catch (err) {
    // 잘리거나 깨진 본문은 상태 코드 없는 오류로 온다. 보낸 쪽 잘못이므로 500이 아니라 400이다.
    if (err instanceof Error && 'statusCode' in err) throw err;
    throw new AppError('BAD_REQUEST');
  }
}

async function assertDiskSpace(dir: string, minFreeBytes: number) {
  await mkdir(dir, { recursive: true, mode: 0o750 });
  const { bavail, bsize } = await statfs(dir);
  if (bavail * bsize < minFreeBytes) throw new AppError('STORAGE_FULL');
}

async function assertRequesterLimit(tx: Tx, clientIp: string | null, size: number) {
  await lockKey(tx, 'requester-attachments');
  const [used] = await tx
    .select({
      total: sum(attachments.sizeBytes).mapWith(Number),
      sameAddress:
        sql`sum(${attachments.sizeBytes}) FILTER (WHERE ${tickets.clientIp} = ${clientIp}::inet)`.mapWith(
          Number,
        ),
    })
    .from(attachments)
    .innerJoin(tickets, eq(tickets.id, attachments.ticketId))
    .where(
      and(isNull(attachments.uploaderId), gt(attachments.createdAt, sql`now() - interval '1 day'`)),
    );
  if (
    (used?.total ?? 0) + size > REQUESTER_LIMIT.total ||
    (used?.sameAddress ?? 0) + size > REQUESTER_LIMIT.perAddress
  )
    throw new AppError('UPLOAD_LIMIT');
}

type SaveOptions = { workLogId?: number; recheck?: Recheck };

export const saveAttachment = (
  db: Db,
  { attachmentDir, minFreeBytes = 3 * GB }: AttachmentOptions,
  req: FastifyRequest,
  actor: Actor,
  ticketId: number,
  options: SaveOptions = {},
) =>
  receive(async () => {
    await assertDiskSpace(attachmentDir, minFreeBytes);
    await store(db, attachmentDir, req, actor, ticketId, options);
  });

async function store(
  db: Db,
  dir: string,
  req: FastifyRequest,
  actor: Actor,
  ticketId: number,
  { workLogId, recheck }: SaveOptions,
) {
  const { name, content } = await readFile(req);
  const originalName = cleanName(name).slice(-200);
  const mimeType = detectType(originalName, content);
  const storageKey = randomUUID();
  const path = pathOf(dir, storageKey);

  let written = false;
  try {
    await db.transaction(async (tx) => {
      const ticket = await lockTicket(tx, actor, ticketId);
      await recheck?.(tx);
      assertEditable(ticket);
      const [existing] = await tx
        .select({ n: count() })
        .from(attachments)
        .where(
          and(
            eq(attachments.ticketId, ticketId),
            // 요청자의 한도에 증빙 파일을 세면 볼 수 없는 파일의 수를 알게 된다.
            actor === 'REQUESTER' ? isNull(attachments.workLogId) : undefined,
          ),
        );
      if ((existing?.n ?? 0) >= MAX_ATTACHMENTS) throw new AppError('TOO_MANY_FILES');
      if (workLogId !== undefined) {
        const [log] = await tx
          .select({ id: workLogs.id })
          .from(workLogs)
          .where(and(eq(workLogs.id, workLogId), eq(workLogs.ticketId, ticketId)));
        if (!log) throw new AppError('NOT_FOUND');
      }
      if (actor === 'REQUESTER') await assertRequesterLimit(tx, ticket.clientIp, content.length);
      await tx.insert(attachments).values({
        ticketId,
        workLogId,
        uploaderId: actor === 'REQUESTER' ? null : actor.id,
        originalName,
        storageKey,
        mimeType,
        sizeBytes: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
        // DB 기본값은 트랜잭션을 시작한 시각이라, 먼저 쓴 메시지보다 앞에 놓일 수 있다.
        createdAt: new Date(),
      });
      // 증빙 파일 이름이 요청자의 이력에 보이지 않게 한다.
      if (workLogId === undefined)
        await addEvent(tx, ticketId, actor, 'ATTACHMENT', { toValue: originalName });
      await mkdir(join(dir, storageKey.slice(0, 2)), { recursive: true, mode: 0o750 });
      written = true;
      await writeFile(path, content, { mode: 0o640 });
    });
  } catch (err) {
    if (written) await unlink(path).catch(() => undefined);
    throw err;
  }
}

/**
 * 자기가 올린 첨부만 지운다. 작업 증빙은 작업 기록과 함께 지우므로 여기서는 다루지 않는다.
 * 감사 로그에는 파일 이름도 남기지 않고, 이력에 적혀 있던 이름도 지운다.
 */
export async function deleteAttachment(
  db: Db,
  dir: string,
  req: FastifyRequest,
  actor: Actor,
  target: { ticketId?: number; attachmentId: number },
  recheck?: Recheck,
) {
  const own = and(
    eq(attachments.id, target.attachmentId),
    target.ticketId === undefined ? undefined : eq(attachments.ticketId, target.ticketId),
    isNull(attachments.workLogId),
    actor === 'REQUESTER' ? isNull(attachments.uploaderId) : eq(attachments.uploaderId, actor.id),
  );
  const key = await db.transaction(async (tx) => {
    const [found] = await tx
      .select({ ticketId: attachments.ticketId })
      .from(attachments)
      .where(own);
    if (!found) throw new AppError('NOT_FOUND');
    const ticket = await lockTicket(tx, actor, found.ticketId);
    await recheck?.(tx);
    assertEditable(ticket);
    const [deleted] = await tx.delete(attachments).where(own).returning();
    if (!deleted) throw new AppError('NOT_FOUND');
    await tx.execute(sql`UPDATE ${ticketEvents} SET to_value = NULL WHERE id = (
      SELECT e.id FROM ${ticketEvents} e
      WHERE e.ticket_id = ${found.ticketId} AND e.type = 'ATTACHMENT' AND e.to_value = ${deleted.originalName}
        AND e.actor_id IS NOT DISTINCT FROM ${deleted.uploaderId}
      ORDER BY abs(extract(epoch FROM e.created_at - ${deleted.createdAt.toISOString()}::timestamptz)) LIMIT 1)`);
    await writeAudit(tx, req, {
      action: 'ATTACHMENT_DELETE',
      entityType: 'ticket',
      entityId: found.ticketId,
      after: { attachmentId: target.attachmentId },
    });
    return deleted.storageKey;
  });
  await removeFiles(dir, [key]);
}

export async function removeFiles(dir: string, keys: string[]) {
  await Promise.all(keys.map((key) => unlink(pathOf(dir, key)).catch(() => undefined)));
}

/** scope는 이 사람이 볼 수 있는 첨부의 조건이다(tickets를 조인한다). */
export async function sendAttachment(
  db: Db,
  dir: string,
  reply: FastifyReply,
  attachmentId: number,
  scope: SQL | undefined,
) {
  const [file] = await db
    .select({
      originalName: attachments.originalName,
      storageKey: attachments.storageKey,
      mimeType: attachments.mimeType,
      sizeBytes: attachments.sizeBytes,
    })
    .from(attachments)
    .innerJoin(tickets, eq(tickets.id, attachments.ticketId))
    .where(and(eq(attachments.id, attachmentId), scope));
  if (!file) throw new AppError('NOT_FOUND');
  return (
    reply
      .type(file.mimeType)
      .header('content-length', file.sizeBytes)
      // 브라우저가 열지 않고 항상 내려받게 해, 올린 파일이 이 사이트에서 실행되지 않는다.
      .header('content-disposition', attachmentDisposition(file.originalName))
      .header('x-content-type-options', 'nosniff')
      .send(createReadStream(pathOf(dir, file.storageKey)))
  );
}

export const attachmentDisposition = (name: string) =>
  `attachment; filename*=UTF-8''${encodeURIComponent(name).replaceAll(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
