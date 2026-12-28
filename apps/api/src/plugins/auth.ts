import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { can, type CurrentUser, type Permission } from '@itoc/shared';
import { and, eq, gt, isNull, lt } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../db/client.ts';
import { aiDevices, sessions, users } from '../db/schema.ts';
import { AppError } from '../lib/errors.ts';

export interface AuthOptions {
  sessionSecret: string;
  cookieSecure: boolean;
}

interface Session {
  id: string;
  user: CurrentUser;
  csrfToken: string;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** 모든 라우트가 반드시 선언한다. 빠뜨리면 서버가 기동하지 않는다. */
    access?:
      | 'public'
      /** 로그인 없는 직원 접수. 요청 단건은 modules/intake가 확인코드로 묶인 브라우저인지 검사한다. */
      | 'requester'
      /** 문지기를 설치한 개발자 PC. PC마다 따로 준 토큰(Authorization: Bearer)으로 들어온다. */
      | 'device'
      | 'authenticated'
      | Permission;
    /** 최초 비밀번호를 바꾸기 전에도 쓸 수 있는 라우트 */
    allowPasswordChangePending?: boolean;
  }
  interface FastifyRequest {
    session: Session | null;
    device: { id: number } | null;
  }
}

export const SESSION_COOKIE = 'itoc_session';
const SESSION_HOURS = 12;
const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const csrfTokenFor = (token: string, secret: string) =>
  createHmac('sha256', secret).update(token).digest('base64url');

export function safeEqual(a: string, b: string) {
  const [x, y] = [Buffer.from(a), Buffer.from(b)];
  return x.length === y.length && timingSafeEqual(x, y);
}

/** 원본 토큰은 쿠키에만 있고 DB에는 해시만 저장한다. */
export async function createSession(
  db: Pick<Db, 'insert' | 'delete'>,
  userId: number,
  client: { ip?: string; userAgent?: string } = {},
) {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 3_600_000);
  await db
    .delete(sessions)
    .where(and(eq(sessions.userId, userId), lt(sessions.expiresAt, new Date())));
  await db.insert(sessions).values({
    id: hashToken(token),
    userId,
    expiresAt,
    ipAddress: client.ip,
    userAgent: client.userAgent,
  });
  return { token, expiresAt };
}

async function findSession(db: Db, token: string, secret: string): Promise<Session | null> {
  const id = hashToken(token);
  // 요청마다 확인하므로 계정 비활성화와 역할 변경이 즉시 적용된다.
  const [user] = await db
    .select({
      id: users.id,
      loginId: users.loginId,
      name: users.name,
      role: users.role,
      mustChangePassword: users.mustChangePassword,
      locale: users.locale,
      theme: users.theme,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.id, id), gt(sessions.expiresAt, new Date()), eq(users.isActive, true)));
  return user ? { id, user, csrfToken: csrfTokenFor(token, secret) } : null;
}

/** 거둬들인 토큰은 바로 막힌다. 쿠키를 쓰지 않으므로 다른 사이트가 대신 보낼 수 없다(CSRF 없음). */
async function findDevice(db: Db, header: string | undefined) {
  const token = /^Bearer ([\w-]{20,100})$/.exec(header ?? '')?.[1];
  if (!token) return null;
  const [device] = await db
    .select({ id: aiDevices.id })
    .from(aiDevices)
    .where(and(eq(aiDevices.tokenHash, hashToken(token)), isNull(aiDevices.revokedAt)));
  return device ?? null;
}

/** 루트 인스턴스에 직접 훅을 건다. 이후 등록되는 모든 라우트에 적용된다. */
export function setupAuth(app: FastifyInstance, { sessionSecret }: AuthOptions) {
  app.decorateRequest('session', null);
  app.decorateRequest('device', null);

  app.addHook('onRoute', (route) => {
    if (!route.config?.access) {
      throw new Error(`${String(route.method)} ${route.url}: config.access를 선언해야 합니다.`);
    }
  });

  app.addHook('onRequest', async (req: FastifyRequest, reply: FastifyReply) => {
    void reply.header('cache-control', 'no-store');
    if (req.is404) return;
    const { access, allowPasswordChangePending } = req.routeOptions.config;
    if (access === 'public') return;
    if (access === 'requester') {
      // 다른 사이트의 폼은 이 헤더를 붙일 수 없다(CSRF 방지). 쿠키도 SameSite=Strict다.
      if (!SAFE_METHODS.includes(req.method) && req.headers['x-itoc-client'] !== 'web')
        throw new AppError('CSRF_INVALID');
      return;
    }

    if (access === 'device') {
      req.device = await findDevice(app.db, req.headers.authorization);
      if (!req.device) throw new AppError('UNAUTHENTICATED');
      return;
    }

    const token = app.parseCookie(req.headers.cookie ?? '')[SESSION_COOKIE];
    req.session = token ? await findSession(app.db, token, sessionSecret) : null;
    if (!req.session || !access) {
      throw new AppError('UNAUTHENTICATED');
    }
    const { user, csrfToken } = req.session;
    if (user.mustChangePassword && !allowPasswordChangePending) {
      throw new AppError('PASSWORD_CHANGE_REQUIRED');
    }
    if (access !== 'authenticated' && !can(user.role, access)) {
      throw new AppError('FORBIDDEN');
    }
    if (
      !SAFE_METHODS.includes(req.method) &&
      !safeEqual(String(req.headers['x-csrf-token'] ?? ''), csrfToken)
    ) {
      throw new AppError('CSRF_INVALID');
    }
  });
}

/** 오래 열어 둔 연결에서, 처음 확인한 로그인이 아직 그대로인지 다시 본다. */
export const currentSession = (req: FastifyRequest, secret: string) => {
  const token = req.server.parseCookie(req.headers.cookie ?? '')[SESSION_COOKIE];
  return token ? findSession(req.server.db, token, secret) : Promise.resolve(null);
};

/** access가 public이 아닌 라우트의 핸들러에서 쓴다. */
export function requireSession(req: FastifyRequest): Session {
  if (!req.session) throw new AppError('UNAUTHENTICATED');
  return req.session;
}

/** access가 device인 라우트의 핸들러에서 쓴다. */
export function requireDevice(req: FastifyRequest) {
  if (!req.device) throw new AppError('UNAUTHENTICATED');
  return req.device;
}

export { csrfTokenFor };
