import type { AuditAction, AuditEntity, UserRole } from '@itoc/shared';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { auditLogs } from '../db/schema.ts';

interface AuditEntry {
  action: AuditAction;
  entityType?: AuditEntity;
  entityId?: string | number;
  before?: unknown;
  after?: unknown;
  /** 로그인처럼 아직 세션이 없을 때만 직접 지정한다. */
  actor?: { id: number; role: UserRole };
}

/** 변경과 감사 로그가 함께 저장되도록, 변경한 트랜잭션을 db로 넘긴다. */
export async function writeAudit(db: Pick<Db, 'insert'>, req: FastifyRequest, entry: AuditEntry) {
  const { actor = req.session?.user, entityId, ...rest } = entry;
  await db.insert(auditLogs).values({
    ...rest,
    entityId: entityId === undefined ? undefined : String(entityId),
    actorId: actor?.id,
    actorRole: actor?.role,
    ipAddress: req.ip,
    userAgent: req.headers['user-agent'],
    requestId: req.id,
  });
}
