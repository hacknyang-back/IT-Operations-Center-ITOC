import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { REMEMBER_DAYS, TEMPORARY_HOURS } from '@itoc/shared';
import { and, eq, gt, inArray, lt } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import { requesterSessions, requesterSessionTickets, tickets } from '../../db/schema.ts';
import { AppError } from '../../lib/errors.ts';
import { type AuthOptions, hashToken, safeEqual } from '../../plugins/auth.ts';
import type { Tx } from '../tickets/service.ts';

const HOUR = 3_600_000;
/**
 * 기억하기를 고른 요청과 고르지 않은 요청을 다른 쿠키에 담는다.
 * 그래야 공용 PC에서 기억하지 않기로 한 요청이 브라우저를 닫을 때 함께 사라진다.
 */
const REMEMBERED = { cookie: 'itoc_requests', hours: REMEMBER_DAYS * 24 };
const TEMPORARY = { cookie: 'itoc_requests_tmp', hours: TEMPORARY_HOURS };

const cookieOptions = ({ cookieSecure }: Pick<AuthOptions, 'cookieSecure'>) =>
  ({ path: '/', httpOnly: true, sameSite: 'strict', secure: cookieSecure }) as const;

/** 쿠키 하나에 기억하는 요청 수. 넘으면 오래된 것부터 잊는다. */
const MAX_REMEMBERED = 50;
const tokensIn = (req: FastifyRequest, cookie: string) =>
  (req.server.parseCookie(req.headers.cookie ?? '')[cookie] ?? '')
    .split('.')
    .filter(Boolean)
    .slice(-MAX_REMEMBERED);

/** 이 브라우저의 유효한 세션에 속하는지 보는 조건 */
export const inMySessions = (req: FastifyRequest) => {
  const ids = [REMEMBERED, TEMPORARY].flatMap(({ cookie }) => tokensIn(req, cookie)).map(hashToken);
  return and(inArray(requesterSessions.id, ids), gt(requesterSessions.expiresAt, new Date()));
};

/**
 * 요청마다 세션을 따로 만들고 쿠키에는 그 토큰들을 이어 담는다. 토큰 하나는 요청 하나만 열어야
 * 여러 사람이 함께 쓰는 PC에서도 요청끼리 섞이지 않고, 기억하는 기한도 요청마다 지켜진다.
 */
export async function rememberTicket(
  tx: Tx,
  req: FastifyRequest,
  reply: FastifyReply,
  auth: AuthOptions,
  ticketId: number,
  remember: boolean,
) {
  const { cookie, hours } = remember ? REMEMBERED : TEMPORARY;
  const expiresAt = new Date(Date.now() + hours * HOUR);
  const previous = tokensIn(req, cookie);
  const ids = previous.map(hashToken);
  // 이미 기억하던 요청이면 옛 연결을 새 것으로 바꾼다.
  await tx
    .delete(requesterSessionTickets)
    .where(
      and(
        inArray(requesterSessionTickets.sessionId, ids),
        eq(requesterSessionTickets.ticketId, ticketId),
      ),
    );
  // 서버가 만들지 않았거나 끝난 쿠키 값은 이어 쓰지 않는다(세션 고정 방지).
  const alive = await tx
    .selectDistinct({ id: requesterSessions.id })
    .from(requesterSessions)
    .innerJoin(requesterSessionTickets, eq(requesterSessionTickets.sessionId, requesterSessions.id))
    .where(
      and(
        inArray(requesterSessions.id, ids),
        eq(requesterSessions.remember, remember),
        gt(requesterSessions.expiresAt, new Date()),
      ),
    );
  const kept = previous.filter((token) => alive.some(({ id }) => id === hashToken(token)));

  const token = randomBytes(32).toString('base64url');
  await tx.insert(requesterSessions).values({ id: hashToken(token), remember, expiresAt });
  await tx.insert(requesterSessionTickets).values({ sessionId: hashToken(token), ticketId });
  void reply.setCookie(cookie, [...kept, token].slice(-MAX_REMEMBERED).join('.'), {
    ...cookieOptions(auth),
    ...(remember && { expires: expiresAt }),
  });
}

/** 이 브라우저가 볼 수 있는 요청의 id. 아니면 요청이 있는지도 알려주지 않는다(404). */
export async function myTicketId(db: Pick<Db, 'select'>, req: FastifyRequest, ticketNo: string) {
  const [row] = await db
    .select({ id: tickets.id })
    .from(requesterSessionTickets)
    .innerJoin(requesterSessions, eq(requesterSessions.id, requesterSessionTickets.sessionId))
    .innerJoin(tickets, eq(tickets.id, requesterSessionTickets.ticketId))
    .where(and(inMySessions(req), eq(tickets.ticketNo, ticketNo)));
  if (!row) throw new AppError('NOT_FOUND');
  return row.id;
}

/** 이 브라우저가 볼 수 있는 모든 요청의 id */
export async function mySessionTickets(db: Db, req: FastifyRequest) {
  const rows = await db
    .selectDistinct({ id: requesterSessionTickets.ticketId })
    .from(requesterSessionTickets)
    .innerJoin(requesterSessions, eq(requesterSessions.id, requesterSessionTickets.sessionId))
    .where(inMySessions(req));
  return rows.map((r) => r.id);
}

export async function forgetTicket(db: Db, req: FastifyRequest, ticketNo: string) {
  const ticketId = await myTicketId(db, req, ticketNo);
  const sessions = db.select({ id: requesterSessions.id }).from(requesterSessions);
  await db
    .delete(requesterSessionTickets)
    .where(
      and(
        eq(requesterSessionTickets.ticketId, ticketId),
        inArray(requesterSessionTickets.sessionId, sessions.where(inMySessions(req))),
      ),
    );
}

export async function forgetAll(
  db: Db,
  req: FastifyRequest,
  reply: FastifyReply,
  auth: AuthOptions,
) {
  await db.delete(requesterSessions).where(inMySessions(req));
  for (const { cookie } of [REMEMBERED, TEMPORARY]) reply.clearCookie(cookie, cookieOptions(auth));
}

export const deleteExpiredRequesterSessions = (db: Db) =>
  db.delete(requesterSessions).where(lt(requesterSessions.expiresAt, new Date()));

// ── 접수 화면 토큰 ──
const MIN_AGE = 2_000; // 사람이 제목을 적는 데 걸리는 최소 시간
const MAX_AGE = 24 * HOUR;

/** 접수 한 번에 하나씩 쓰는 서명된 번호. 중복 접수를 막고, 화면을 거치지 않은 자동 접수를 걸러 낸다. */
export function issueFormToken(secret: string, issuedAt = Date.now()) {
  const body = `${randomUUID()}.${issuedAt}`;
  return `${body}.${sign(body, secret)}`;
}
const sign = (body: string, secret: string) =>
  createHmac('sha256', secret).update(`intake:${body}`).digest('base64url');

export function readFormToken(token: string, secret: string) {
  const [submissionId = '', issuedAt = '', signature = ''] = token.split('.');
  if (!safeEqual(signature, sign(`${submissionId}.${issuedAt}`, secret)))
    throw new AppError('FORM_EXPIRED');
  const age = Date.now() - Number(issuedAt);
  if (age > MAX_AGE) throw new AppError('FORM_EXPIRED');
  if (age < MIN_AGE) throw new AppError('TOO_MANY_REQUESTS');
  return submissionId;
}
