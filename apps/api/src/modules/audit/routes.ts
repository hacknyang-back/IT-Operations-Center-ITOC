import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { type AuditListQuery, auditListQuery, auditListResponse } from '@itoc/shared';
import { and, count, desc, eq, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.ts';
import { auditLogs, users } from '../../db/schema.ts';
import { inDays } from '../tickets/filter.ts';

type Values = Record<string, unknown> | null;

/** 번호만으로는 무엇인지 알 수 없어 지금의 자산번호·이름을 함께 보여 준다. */
const entityLabel = sql<string | null>`CASE audit_logs.entity_type
  WHEN 'user' THEN (SELECT name FROM users x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'ticket' THEN (SELECT ticket_no FROM tickets x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'asset' THEN (SELECT asset_tag FROM assets x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'employee' THEN (SELECT name FROM employees x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'department' THEN (SELECT name FROM departments x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'location' THEN (SELECT concat_ws(' ', building, floor, room) FROM locations x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'vlan' THEN (SELECT name FROM vlans x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'subnet' THEN (SELECT cidr::text FROM subnets x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'seat' THEN (SELECT concat_ws(' ', l.building, l.floor, l.room, x.label) FROM seats x JOIN locations l ON l.id = x.location_id WHERE x.id = audit_logs.entity_id::int)
  WHEN 'aiDevice' THEN (SELECT name FROM ai_devices x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'aiSkill' THEN (SELECT name FROM ai_skills x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'aiCheck' THEN (SELECT pc_name FROM ai_checks x WHERE x.id = audit_logs.entity_id::int)
  WHEN 'ip' THEN audit_logs.entity_id
END`;

async function listAudit(db: Db, query: AuditListQuery) {
  const where = and(
    inDays(sql`${auditLogs.createdAt}`, query.from, query.to),
    query.action && eq(auditLogs.action, query.action),
    query.actorId ? eq(auditLogs.actorId, query.actorId) : undefined,
    query.entityType && eq(auditLogs.entityType, query.entityType),
    query.entityId ? eq(auditLogs.entityId, query.entityId) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(auditLogs).where(where);
  const items = await db
    .select({
      id: auditLogs.id,
      createdAt: auditLogs.createdAt,
      action: auditLogs.action,
      actorId: auditLogs.actorId,
      actorName: users.name,
      actorRole: auditLogs.actorRole,
      entityType: auditLogs.entityType,
      entityId: auditLogs.entityId,
      entityLabel,
      before: sql<Values>`${auditLogs.before}`,
      after: sql<Values>`${auditLogs.after}`,
      ipAddress: auditLogs.ipAddress,
    })
    .from(auditLogs)
    .leftJoin(users, eq(users.id, auditLogs.actorId))
    .where(where)
    .orderBy(desc(auditLogs.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const actors = await db
    .select({ id: users.id, name: users.name, loginId: users.loginId })
    .from(users)
    .orderBy(users.name, users.id);
  return { items, total: total?.n ?? 0, actors };
}

/** 조회만 있다. 감사 로그의 수정·삭제는 DB가 거부한다. */
export const auditRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/audit-logs',
    {
      config: { access: 'audit.read' },
      schema: { querystring: auditListQuery, response: { 200: auditListResponse } },
    },
    async (req) => listAudit(app.db, req.query),
  );
};
