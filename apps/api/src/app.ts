import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from '@fastify/type-provider-zod';
import type { ErrorResponse } from '@itoc/shared';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import { createDb, type Db } from './db/client.ts';
import { healthRoutes } from './modules/health/routes.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

z.config(z.locales.ko());

export function buildApp(databaseUrl: string, options: FastifyServerOptions = {}) {
  const app = Fastify(options);
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = createDb(databaseUrl, (err) => app.log.error(err, '유휴 DB 연결 오류'));
  app.decorate('db', db);
  app.addHook('onClose', () => db.$client.end());

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (hasZodFastifySchemaValidationErrors(err)) {
      return reply.code(400).send({
        error: {
          code: 'VALIDATION_ERROR',
          message: '입력값을 확인해 주세요.',
          details: err.validation.map((v) => ({ path: v.instancePath, message: v.message })),
        },
      } satisfies ErrorResponse);
    }
    const status = err.statusCode ?? 500;
    if (status >= 400 && status < 500) {
      return reply.code(status).send({
        error: { code: err.code ?? 'BAD_REQUEST', message: '요청을 처리할 수 없습니다.' },
      } satisfies ErrorResponse);
    }
    req.log.error(err);
    return reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: '서버 오류가 발생했습니다.' },
    } satisfies ErrorResponse);
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send({
      error: { code: 'NOT_FOUND', message: '요청한 대상을 찾을 수 없습니다.' },
    } satisfies ErrorResponse),
  );

  app.register(healthRoutes, { prefix: '/api' });
  return app;
}
