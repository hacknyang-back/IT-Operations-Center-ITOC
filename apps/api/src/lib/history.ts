import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../db/client.ts';
import { auditLogs, users } from '../db/schema.ts';

type Snapshot = Record<string, unknown>;

/** 바뀐 항목만 남긴다. 아무것도 바뀌지 않았으면 null. */
export function diff(before: Snapshot, after: Snapshot) {
  const changed = [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
  if (changed.length === 0) return null;
  const pick = (from: Snapshot) =>
    Object.fromEntries(changed.map((key) => [key, from[key] ?? null]));
  return { before: pick(before), after: pick(after) };
}

/** 대장 한 건의 변경 이력. 감사 로그가 원본이라 따로 저장하지 않는다. */
export const changesOf = (db: Db, entityType: string, entityId: number) =>
  db
    .select({
      id: auditLogs.id,
      action: auditLogs.action,
      actorName: users.name,
      before: sql<Snapshot | null>`${auditLogs.before}`,
      after: sql<Snapshot | null>`${auditLogs.after}`,
      createdAt: auditLogs.createdAt,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(and(eq(auditLogs.entityType, entityType), eq(auditLogs.entityId, String(entityId))))
    .orderBy(desc(auditLogs.id))
    .limit(200);
