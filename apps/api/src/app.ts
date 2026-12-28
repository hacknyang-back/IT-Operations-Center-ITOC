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
import { CONSTRAINT_ERRORS, dbError, FOREIGN_KEY_VIOLATION, isBusy } from './lib/db-errors.ts';
import { AppError } from './lib/errors.ts';
import { aiGuardRoutes, aiIntakeRoutes, aiRoutes } from './modules/ai/routes.ts';
import { assetRoutes } from './modules/assets/routes.ts';
import { auditRoutes } from './modules/audit/routes.ts';
import { authRoutes } from './modules/auth/routes.ts';
import { directoryRoutes } from './modules/directory/routes.ts';
import { createLive } from './modules/events/live.ts';
import { eventRoutes } from './modules/events/routes.ts';
import { healthRoutes } from './modules/health/routes.ts';
import { intakeRoutes } from './modules/intake/routes.ts';
import { networkRoutes } from './modules/network/routes.ts';
import { notificationRoutes } from './modules/notifications/routes.ts';
import { reportRoutes } from './modules/reports/routes.ts';
import { seatRoutes } from './modules/seats/routes.ts';
import { settingsRoutes } from './modules/settings/routes.ts';
import type { AttachmentOptions } from './modules/tickets/attachments.ts';
import { ticketRoutes } from './modules/tickets/routes.ts';
import { userRoutes } from './modules/users/routes.ts';
import { type AuthOptions, setupAuth } from './plugins/auth.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

z.config(z.locales.ko());

export interface AppOptions extends AuthOptions, AttachmentOptions {
  databaseUrl: string;
  /** 시험 서버 전용. 운영에서 켜면 만들지 않는다. */
  rateLimitOff?: boolean;
}

const NUL_MESSAGE = '제어 문자(NUL)는 입력할 수 없습니다.';
/** 객체 안 문자열(키 포함)에 NUL이 있으면 그 위치를, 없으면 undefined. */
function findNul(value: unknown, path = ''): string | undefined {
  if (typeof value === 'string') return value.includes('\0') ? path : undefined;
  if (typeof value !== 'object' || value === null) return undefined;
  for (const [key, child] of Object.entries(value)) {
    const here = `${path}/${key}`;
    if (key.includes('\0')) return here;
    const found = findNul(child, here);
    if (found !== undefined) return found;
  }
  return undefined;
}

export function buildApp(
  { databaseUrl, attachmentDir, minFreeBytes, rateLimitOff = false, ...auth }: AppOptions,
  options: FastifyServerOptions = {},
) {
  if (rateLimitOff && process.env.NODE_ENV === 'production')
    throw new Error('운영에서는 속도 제한을 끌 수 없습니다.');
  // 같은 서버의 nginx·Vite 프록시가 보낸 X-Forwarded-For만 믿는다.
  const app = Fastify({ trustProxy: 'loopback', ...options });
  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  const db = createDb(databaseUrl, (err) => app.log.error(err, '유휴 DB 연결 오류'));
  app.decorate('db', db);
  app.addHook('onClose', () => db.$client.end());
  const live = createLive(databaseUrl, app.log);
  app.addHook('preClose', () => live.close());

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
    if (isBusy(err)) {
      req.log.warn(err, '잠시 처리하지 못함');
      return send('BUSY');
    }
    const status = err.statusCode ?? 500;
    if (status === 429) return send('TOO_MANY_REQUESTS');
    if (status === 413) return send('FILE_TOO_LARGE');
    if (status >= 400 && status < 500) return send('BAD_REQUEST');
    req.log.error(err, '처리하지 못한 오류');
    return send('INTERNAL_ERROR');
  });

  // PostgreSQL은 문자열의 NUL 문자를 저장할 수 없어 500이 된다. 어떤 화면의 입력이든 여기서 400으로 거른다(보안 점검 04에서 발견).
  app.addHook('preValidation', async (req) => {
    const where = findNul(req.query) ?? findNul(req.body);
    if (where !== undefined)
      throw new AppError('VALIDATION_ERROR', [{ path: where, message: NUL_MESSAGE }]);
  });

  app.setNotFoundHandler(() => {
    throw new AppError('NOT_FOUND');
  });

  app.register(cookie);
  app.register(rateLimit, { global: false, allowList: () => rateLimitOff });
  app.register(multipart);
  setupAuth(app, auth);
  app.register(healthRoutes, { prefix: '/api' });
  app.register(authRoutes, { prefix: '/api/auth', ...auth });
  app.register(ticketRoutes, { prefix: '/api', attachmentDir, minFreeBytes });
  app.register(intakeRoutes, { prefix: '/api/intake', attachmentDir, minFreeBytes, ...auth });
  app.register(aiIntakeRoutes, { prefix: '/api/intake/ai', ...auth });
  app.register(aiRoutes, { prefix: '/api/ai' });
  app.register(aiGuardRoutes, { prefix: '/api/ai-guard' });
  app.register(assetRoutes, { prefix: '/api' });
  app.register(directoryRoutes, { prefix: '/api' });
  app.register(networkRoutes, { prefix: '/api' });
  app.register(reportRoutes, { prefix: '/api' });
  app.register(notificationRoutes, { prefix: '/api' });
  app.register(seatRoutes, { prefix: '/api' });
  app.register(settingsRoutes, { prefix: '/api' });
  app.register(eventRoutes, { prefix: '/api', live, ...auth });
  app.register(userRoutes, { prefix: '/api' });
  app.register(auditRoutes, { prefix: '/api' });
  return app;
}
