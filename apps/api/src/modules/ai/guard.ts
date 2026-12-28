import { randomBytes } from 'node:crypto';
import type { BlockListQuery, BlockReport, createDeviceRequest } from '@itoc/shared';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { aiBlocks, aiDevices, assets } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { hashToken, requireSession } from '../../plugins/auth.ts';
import { inDays } from '../tickets/filter.ts';

export function createDevice(
  db: Db,
  req: FastifyRequest,
  body: z.infer<typeof createDeviceRequest>,
) {
  const token = randomBytes(32).toString('base64url');
  return db.transaction(async (tx) => {
    const [device] = await tx
      .insert(aiDevices)
      .values({
        name: body.name,
        platform: body.platform,
        assetId: body.assetId ?? null,
        tokenHash: hashToken(token),
        createdBy: requireSession(req).user.id,
      })
      .returning({ id: aiDevices.id });
    if (!device) throw new Error('등록하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'AI_DEVICE_CREATE',
      entityType: 'aiDevice',
      entityId: device.id,
      after: { name: body.name, platform: body.platform },
    });
    return { id: device.id, token };
  });
}

/** 잃어버렸거나 쓰지 않는 PC의 토큰을 거둔다. 기록은 남는다. */
export function revokeDevice(db: Db, req: FastifyRequest, deviceId: number) {
  return db.transaction(async (tx) => {
    const [device] = await tx
      .select({ id: aiDevices.id, name: aiDevices.name, revokedAt: aiDevices.revokedAt })
      .from(aiDevices)
      .where(eq(aiDevices.id, deviceId))
      .for('update');
    if (!device) throw new AppError('NOT_FOUND');
    if (device.revokedAt) return;
    await tx.update(aiDevices).set({ revokedAt: new Date() }).where(eq(aiDevices.id, device.id));
    await writeAudit(tx, req, {
      action: 'AI_DEVICE_REVOKE',
      entityType: 'aiDevice',
      entityId: device.id,
      before: { name: device.name },
    });
  });
}

export const listDevices = (db: Db) =>
  db
    .select({
      id: aiDevices.id,
      name: aiDevices.name,
      platform: aiDevices.platform,
      assetTag: assets.assetTag,
      guardVersion: aiDevices.guardVersion,
      lastSeenAt: aiDevices.lastSeenAt,
      revokedAt: aiDevices.revokedAt,
      createdAt: aiDevices.createdAt,
      blockCount:
        sql<number>`(SELECT count(*) FROM ${aiBlocks} b WHERE b.device_id = ${aiDevices.id})`.mapWith(
          Number,
        ),
    })
    .from(aiDevices)
    .leftJoin(assets, eq(assets.id, aiDevices.assetId))
    .orderBy(sql`${aiDevices.revokedAt} IS NOT NULL`, aiDevices.name);

export const markSeen = (db: Db, deviceId: number, guardVersion?: string) =>
  db
    .update(aiDevices)
    .set({ lastSeenAt: new Date(), ...(guardVersion && { guardVersion }) })
    .where(eq(aiDevices.id, deviceId));

const BLOCKS_PER_DAY = 1000;

/** 응답을 못 받아 다시 보낸 기록은 한 번만 남는다. */
export async function saveBlocks(db: Db, deviceId: number, body: BlockReport) {
  const today = await db.$count(
    aiBlocks,
    and(eq(aiBlocks.deviceId, deviceId), gt(aiBlocks.receivedAt, sql`now() - interval '24 hours'`)),
  );
  if (today >= BLOCKS_PER_DAY) throw new AppError('TOO_MANY_REQUESTS');
  await db
    .insert(aiBlocks)
    .values(body.blocks.map((b) => ({ ...b, deviceId })))
    .onConflictDoNothing({ target: [aiBlocks.deviceId, aiBlocks.uid] });
  await markSeen(db, deviceId, body.guardVersion);
}

export const blockConditions = (query: Partial<BlockListQuery>) =>
  and(
    query.reason ? eq(aiBlocks.reason, query.reason) : undefined,
    query.deviceId ? eq(aiBlocks.deviceId, query.deviceId) : undefined,
    inDays(aiBlocks.receivedAt, query.from, query.to),
  );

export async function listBlocks(db: Db, query: BlockListQuery) {
  const where = blockConditions(query);
  const items = await db
    .select({
      id: aiBlocks.id,
      deviceName: aiDevices.name,
      reason: aiBlocks.reason,
      tool: aiBlocks.tool,
      skillName: aiBlocks.skillName,
      skillHash: aiBlocks.skillHash,
      occurredAt: aiBlocks.occurredAt,
      receivedAt: aiBlocks.receivedAt,
    })
    .from(aiBlocks)
    .innerJoin(aiDevices, eq(aiDevices.id, aiBlocks.deviceId))
    .where(where)
    .orderBy(desc(aiBlocks.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: await db.$count(aiBlocks, where) };
}
