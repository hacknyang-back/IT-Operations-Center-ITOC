import {
  type decideSkillRequest,
  SKILL_DECISIONS,
  SKILL_STATUSES,
  type SkillListQuery,
  type SkillRequest,
  type SkillStatus,
} from '@itoc/shared';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { aiDevices, aiSkills, users } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { lockKey } from '../../lib/locks.ts';
import { requireSession } from '../../plugins/auth.ts';
import type { Tx } from '../tickets/service.ts';

/** 지금 승인된 파일 묶음의 해시 */
export async function approvedHashes(tx: Tx): Promise<ReadonlySet<string>> {
  const rows = await tx
    .select({ hash: aiSkills.hash })
    .from(aiSkills)
    .where(eq(aiSkills.status, 'APPROVED'));
  return new Set(rows.map((r) => r.hash));
}

export async function approvedSkills(db: Db) {
  const skills = await db
    .select({ name: aiSkills.name, hash: aiSkills.hash })
    .from(aiSkills)
    .where(eq(aiSkills.status, 'APPROVED'))
    .orderBy(aiSkills.name, aiSkills.hash);
  return { issuedAt: new Date(), skills };
}

/** 확인을 기다리는 요청은 PC 한 대에 이만큼만 쌓인다. */
const PENDING_PER_DEVICE = 50;

/** 같은 해시는 한 번만 받는다. 이미 거절한 것을 다시 요청해도 결정은 바뀌지 않는다. */
export function requestSkill(db: Db, deviceId: number, body: SkillRequest) {
  return db.transaction(async (tx) => {
    await lockKey(tx, 'ai-skill-request');
    const [known] = await tx
      .select({ status: aiSkills.status })
      .from(aiSkills)
      .where(eq(aiSkills.hash, body.hash));
    if (known) return known;
    const waiting = await tx.$count(
      aiSkills,
      and(eq(aiSkills.requestedBy, deviceId), eq(aiSkills.status, 'PENDING')),
    );
    if (waiting >= PENDING_PER_DEVICE) throw new AppError('TOO_MANY_REQUESTS');
    await tx.insert(aiSkills).values({ ...body, requestedBy: deviceId });
    return { status: 'PENDING' as const };
  });
}

export async function listSkills(db: Db, query: SkillListQuery) {
  const where = query.status ? eq(aiSkills.status, query.status) : undefined;
  const grouped = await db
    .select({ status: aiSkills.status, n: count() })
    .from(aiSkills)
    .groupBy(aiSkills.status);
  const counts = Object.fromEntries(
    SKILL_STATUSES.map((s) => [s, grouped.find((g) => g.status === s)?.n ?? 0]),
  ) as Record<SkillStatus, number>;
  const items = await db
    .select({
      id: aiSkills.id,
      name: aiSkills.name,
      hash: aiSkills.hash,
      status: aiSkills.status,
      fileCount: aiSkills.fileCount,
      reasons: aiSkills.reasons,
      note: aiSkills.note,
      deviceName: aiDevices.name,
      decidedBy: users.name,
      decidedAt: aiSkills.decidedAt,
      decisionNote: aiSkills.decisionNote,
      createdAt: aiSkills.createdAt,
      version: aiSkills.version,
    })
    .from(aiSkills)
    .leftJoin(aiDevices, eq(aiDevices.id, aiSkills.requestedBy))
    .leftJoin(users, eq(users.id, aiSkills.decidedBy))
    .where(where)
    .orderBy(sql`${aiSkills.status} = 'PENDING' DESC`, desc(aiSkills.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return {
    items,
    counts,
    total: query.status ? counts[query.status] : SKILL_STATUSES.reduce((n, s) => n + counts[s], 0),
  };
}

export function decideSkill(
  db: Db,
  req: FastifyRequest,
  skillId: number,
  body: z.infer<typeof decideSkillRequest>,
) {
  return db.transaction(async (tx) => {
    const [skill] = await tx.select().from(aiSkills).where(eq(aiSkills.id, skillId)).for('update');
    if (!skill) throw new AppError('NOT_FOUND');
    if (skill.version !== body.version) throw new AppError('VERSION_CONFLICT');
    const next: readonly SkillStatus[] = SKILL_DECISIONS[skill.status];
    if (!next.includes(body.status)) throw new AppError('TRANSITION_NOT_ALLOWED');
    await tx
      .update(aiSkills)
      .set({
        status: body.status,
        decisionNote: body.note,
        decidedBy: requireSession(req).user.id,
        decidedAt: new Date(),
        version: skill.version + 1,
      })
      .where(eq(aiSkills.id, skill.id));
    await writeAudit(tx, req, {
      action: 'AI_SKILL_DECIDE',
      entityType: 'aiSkill',
      entityId: skill.id,
      before: { status: skill.status, hash: skill.hash },
      after: { status: body.status, hash: skill.hash, note: body.note },
    });
  });
}
