import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { errorResponse, healthResponse } from '@itoc/shared';
import { sql } from 'drizzle-orm';
import { appSettings } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { CODE_COMMIT, COMMIT, VERSION } from '../../version.ts';

export const healthRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get(
    '/health',
    {
      config: { access: 'public' },
      schema: { response: { 200: healthResponse, 503: errorResponse } },
    },
    async (req) => {
      try {
        const [row] = await app.db
          .select({ now: sql<string>`now()::text`, dataMode: appSettings.dataMode })
          .from(appSettings);
        if (!row) throw new Error('app_settings 행이 없습니다.');
        return {
          status: 'ok' as const,
          dbTime: new Date(row.now).toISOString(),
          dataMode: row.dataMode,
          version: VERSION,
          commit: COMMIT,
          codeCommit: CODE_COMMIT,
        };
      } catch (err) {
        req.log.error(err, 'DB 상태 확인 실패');
        throw new AppError('DB_UNAVAILABLE');
      }
    },
  );
};
