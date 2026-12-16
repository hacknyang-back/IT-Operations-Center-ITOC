import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, unlink, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import {
  ATTACHMENT_TYPES,
  type CurrentUser,
  MAX_ATTACHMENT_BYTES,
  MAX_ATTACHMENTS,
} from '@itoc/shared';
import { and, count, eq } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import { attachments, tickets, workLogs } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { visibleTickets } from './filter.ts';
import { visibleAttachments } from './queries.ts';
import { addEvent, assertEditable, isStaff, lockTicket } from './service.ts';

type User = Pick<CurrentUser, 'id' | 'role'>;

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
  const signatures = SIGNATURES[ext];
  const matches = signatures
    ? signatures.some((s) => content.subarray(0, s.length).equals(s)) &&
      (ext !== 'webp' || content.subarray(8, 12).toString() === 'WEBP')
    : !content.includes(0); // 텍스트 파일에는 NUL 바이트가 없다.
  if (!mime || content.length === 0 || !matches) throw new AppError('FILE_TYPE_NOT_ALLOWED');
  return mime;
}

/** 제어 문자와 경로를 뺀 표시용 이름. 저장 경로에는 쓰지 않는다. */
const cleanName = (name: string) =>
  // oxlint-disable-next-line no-control-regex -- 제어 문자를 지우는 것이 목적이다.
  basename(name.replaceAll('\\', '/')).replaceAll(/[\u0000-\u001f\u007f]/g, '');

const pathOf = (dir: string, key: string) => join(dir, key.slice(0, 2), key);

export async function saveAttachment(
  db: Db,
  dir: string,
  req: FastifyRequest,
  user: User,
  ticketId: number,
  workLogId?: number,
) {
  if (!req.isMultipart()) throw new AppError('BAD_REQUEST');
  const file = await req.file({ limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 } });
  if (!file) throw new AppError('BAD_REQUEST');
  const content = await file.toBuffer(); // 한도를 넘으면 413 오류를 던진다.
  const originalName = cleanName(file.filename).slice(-200);
  const mimeType = detectType(originalName, content);
  const storageKey = randomUUID();
  const path = pathOf(dir, storageKey);

  let written = false;
  try {
    await db.transaction(async (tx) => {
      const ticket = await lockTicket(tx, user, ticketId);
      assertEditable(ticket);
      const [existing] = await tx
        .select({ n: count() })
        .from(attachments)
        .where(eq(attachments.ticketId, ticketId));
      if ((existing?.n ?? 0) >= MAX_ATTACHMENTS) throw new AppError('TOO_MANY_FILES');
      if (workLogId !== undefined) {
        const [log] = isStaff(user)
          ? await tx
              .select({ id: workLogs.id })
              .from(workLogs)
              .where(and(eq(workLogs.id, workLogId), eq(workLogs.ticketId, ticketId)))
          : [];
        if (!log) throw new AppError('NOT_FOUND');
      }
      await tx.insert(attachments).values({
        ticketId,
        workLogId,
        uploaderId: user.id,
        originalName,
        storageKey,
        mimeType,
        sizeBytes: content.length,
        sha256: createHash('sha256').update(content).digest('hex'),
      });
      // 증빙 파일 이름이 요청자의 이력에 보이지 않게 한다.
      if (workLogId === undefined)
        await addEvent(tx, ticketId, user.id, 'ATTACHMENT', { toValue: originalName });
      await mkdir(join(dir, storageKey.slice(0, 2)), { recursive: true, mode: 0o700 });
      written = true;
      await writeFile(path, content, { mode: 0o600 });
    });
  } catch (err) {
    if (written) await unlink(path).catch(() => undefined);
    throw err;
  }
}

export async function removeFiles(dir: string, keys: string[]) {
  await Promise.all(keys.map((key) => unlink(pathOf(dir, key)).catch(() => undefined)));
}

export async function sendAttachment(
  db: Db,
  dir: string,
  reply: FastifyReply,
  user: User,
  attachmentId: number,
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
    .where(and(eq(attachments.id, attachmentId), visibleTickets(user), visibleAttachments(user)));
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
