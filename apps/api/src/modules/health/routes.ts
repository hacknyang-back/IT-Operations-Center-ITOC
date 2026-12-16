import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { errorResponse, healthResponse } from '@itoc/shared';
import { sql } from 'drizzle-orm';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      config: { access: 'public' },
      schema: { response: { 200: healthResponse, 503: errorResponse } },
    },
    async (req, reply) => {
      try {
        const { rows } = await app.db.execute<{ now: string }>(sql`select now()::text as now`);
        return { status: 'ok' as const, dbTime: new Date(rows[0]?.now ?? '').toISOString() };
      } catch (err) {
        req.log.error(err, 'DB 상태 확인 실패');
        return reply.code(503).send({
          error: { code: 'DB_UNAVAILABLE', message: '데이터베이스에 연결할 수 없습니다.' },
        });
      }
    },
  );
};
