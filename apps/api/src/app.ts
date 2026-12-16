import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import {
  hasZodFastifySchemaValidationErrors,
  serializerCompiler,
  validatorCompiler,
} from '@fastify/type-provider-zod';
import { type ErrorCode, type ErrorResponse, ERRORS } from '@itoc/shared';
import Fastify, { type FastifyError, type FastifyServerOptions } from 'fastify';
import { z } from 'zod';
import { createDb, type Db } from './db/client.ts';
import { CONSTRAINT_ERRORS, dbError, FOREIGN_KEY_VIOLATION } from './lib/db-errors.ts';
import { AppError } from './lib/errors.ts';
import { assetRoutes } from './modules/assets/routes.ts';
import { auditRoutes } from './modules/audit/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { directoryRoutes } from './modules/directory/routes.ts';
import { healthRoutes } from './modules/health/routes.ts';
import { intakeRoutes } from './modules/intake/routes.ts';
import { networkRoutes } from './modules/network/routes.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { reportRoutes } from './modules/reports/routes.ts';
import { ticketRoutes } from './modules/tickets/routes.ts';
import { userRoutes } from './modules/users/routes.ts';
import { type AuthOptions, setupAuth } from './plugins/auth.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

z.config(z.locales.ko());

export interface AppOptions extends AuthOptions {
  databaseUrl: string;
  attachmentDir: string;
}

export function buildApp(
  { databaseUrl, attachmentDir, ...auth }: AppOptions,
  options: FastifyServerOptions = {},
) {
  // 같은 서버의 nginx·Vite 프록시가 보낸 X-Forwarded-For만 믿는다.
  const app = Fastify({ trustProxy: 'loopback', ...options });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = createDb(databaseUrl, (err) => app.log.error(err, '유휴 DB 연결 오류'));
  app.decorate('db', db);
  app.addHook('onClose', () => db.$client.end());

  app.setErrorHandler((err: FastifyError, req, reply) => {
    const send = (code: ErrorCode, details?: unknown) =>
      reply
        .code(ERRORS[code].status)
        .send({ error: { code, message: ERRORS[code].ko, details } } satisfies ErrorResponse);
    if (hasZodFastifySchemaValidationErrors(err)) {
      const details = err.validation.map((v) => ({ path: v.instancePath, message: v.message }));
      return send('VALIDATION_ERROR', details);
    }
    if (err instanceof AppError) return send(err.code, err.details);
    // 없는 부서·위치 등을 가리키는 값
    const { code: sqlState, constraint } = dbError(err);
    if (sqlState === FOREIGN_KEY_VIOLATION) return send('INVALID_REFERENCE');
    const blocked = constraint && CONSTRAINT_ERRORS[constraint];
    if (blocked) return send(blocked);
    const status = err.statusCode ?? 500;
    if (status === 429) return send('TOO_MANY_REQUESTS');
    if (status === 413) return send('FILE_TOO_LARGE');
    if (status >= 400 && status < 500) return send('BAD_REQUEST');
    req.log.error(err);
    return send('INTERNAL_ERROR');
  });

  app.setNotFoundHandler(() => {
    throw new AppError('NOT_FOUND');
  });

  app.register(cookie);
  app.register(rateLimit, { global: false });
  app.register(multipart);
  setupAuth(app, auth);
  app.register(healthRoutes, { prefix: '/api' });
  app.register(authRoutes, { prefix: '/api/auth', ...auth });
  app.register(ticketRoutes, { prefix: '/api', attachmentDir });
  app.register(intakeRoutes, { prefix: '/api/intake', attachmentDir, ...auth });
  app.register(assetRoutes, { prefix: '/api' });
  app.register(directoryRoutes, { prefix: '/api' });
  app.register(networkRoutes, { prefix: '/api' });
  app.register(reportRoutes, { prefix: '/api' });
  app.register(notificationRoutes, { prefix: '/api' });
  app.register(userRoutes, { prefix: '/api' });
  app.register(auditRoutes, { prefix: '/api' });
  return app;
}
