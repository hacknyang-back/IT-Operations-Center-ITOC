import {
  type ChangePasswordRequest,
  LOCK_MINUTES,
  type LoginRequest,
  MAX_FAILURES,
  type Preferences,
} from '@itoc/shared';
import { and, eq, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import { sessions, users } from '../../db/schema.ts';
import { userAgent, writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { hashPassword, verifyPassword } from '../../lib/password.ts';
import { createSession, requireSession } from '../../plugins/auth.ts';

// 없는 아이디도 같은 시간이 걸리도록 비교할 해시
const dummyHash = await hashPassword('존재하지 않는 계정');

// 없는 아이디·비활성·잠금을 구분해 알려주면 계정 존재 여부나 잠금 중 비밀번호 정답 여부가 새어 나간다.
const invalidCredentials = () => new AppError('INVALID_CREDENTIALS');
const isLocked = (user: { lockedUntil: Date | null }) =>
  user.lockedUntil !== null && user.lockedUntil > new Date();

/** 비밀번호를 확인하는 사이에 다른 시도가 계정을 잠갔는지 저장할 때 다시 본다. */
const notLocked = or(isNull(users.lockedUntil), lte(users.lockedUntil, sql`now()`));

async function recordFailure(
  db: Db,
  req: FastifyRequest,
  userId: number,
  action: 'LOGIN_FAIL' | 'PASSWORD_CHANGE_FAIL',
) {
  // 한 문장으로 증가시켜야 동시 시도에서도 횟수가 누락되지 않는다. 잠금이 풀린 뒤에는 1부터 다시 센다.
  const count = sql`(CASE WHEN ${users.lockedUntil} <= now() THEN 1 ELSE ${users.failedLoginCount} + 1 END)`;
  await db.transaction(async (tx) => {
    const [row] = await tx
      .update(users)
      .set({
        failedLoginCount: sql`${count}`,
        lockedUntil: sql`CASE WHEN ${count} >= ${MAX_FAILURES} THEN now() + make_interval(mins => ${LOCK_MINUTES}) END`,
      })
      .where(eq(users.id, userId))
      .returning({ count: users.failedLoginCount });
    const target = { entityType: 'user', entityId: userId } as const;
    await writeAudit(tx, req, { action, ...target });
    if (row?.count === MAX_FAILURES)
      await writeAudit(tx, req, { action: 'ACCOUNT_LOCK', ...target });
  });
}

export async function login(db: Db, req: FastifyRequest, { loginId, password }: LoginRequest) {
  const [user] = await db.select().from(users).where(eq(users.loginId, loginId));

  const matches = await verifyPassword(user?.passwordHash ?? dummyHash, password);
  if (!user?.isActive || isLocked(user)) {
    // 아이디 칸에 비밀번호를 잘못 넣는 일이 있어 입력값은 기록하지 않는다.
    await writeAudit(db, req, {
      action: 'LOGIN_FAIL',
      entityType: 'user',
      entityId: user?.id,
      after: { reason: !user ? 'UNKNOWN_LOGIN_ID' : user.isActive ? 'LOCKED' : 'INACTIVE' },
    });
    throw invalidCredentials();
  }
  if (!matches) {
    await recordFailure(db, req, user.id, 'LOGIN_FAIL');
    throw invalidCredentials();
  }
  if (user.temporaryPasswordExpiresAt && user.temporaryPasswordExpiresAt <= new Date()) {
    await writeAudit(db, req, {
      action: 'LOGIN_FAIL',
      entityType: 'user',
      entityId: user.id,
      after: { reason: 'TEMPORARY_PASSWORD_EXPIRED' },
    });
    throw new AppError('TEMPORARY_PASSWORD_EXPIRED');
  }

  const session = await db.transaction(async (tx) => {
    // 비밀번호를 확인하는 사이에 잠금·비활성화·비밀번호 변경이 있었다면 세션을 만들지 않는다.
    const unlocked = await tx
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(
        and(
          eq(users.id, user.id),
          eq(users.isActive, true),
          eq(users.passwordHash, user.passwordHash),
          notLocked,
        ),
      )
      .returning({ id: users.id });
    if (unlocked.length === 0) throw invalidCredentials();
    await writeAudit(tx, req, {
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      actor: user,
    });
    return createSession(tx, user.id, { ip: req.ip, userAgent: userAgent(req) });
  });
  return { ...session, user };
}

export async function logout(db: Db, req: FastifyRequest) {
  const { id, user } = requireSession(req);
  await db.transaction(async (tx) => {
    await tx.delete(sessions).where(eq(sessions.id, id));
    await writeAudit(tx, req, { action: 'LOGOUT', entityType: 'user', entityId: user.id });
  });
}

export async function changePassword(db: Db, req: FastifyRequest, body: ChangePasswordRequest) {
  const { id: sessionId, user } = requireSession(req);
  if (body.newPassword === body.currentPassword) throw new AppError('PASSWORD_UNCHANGED');
  const [row] = await db
    .select({ passwordHash: users.passwordHash, lockedUntil: users.lockedUntil })
    .from(users)
    .where(eq(users.id, user.id));
  const mismatch = new AppError('CURRENT_PASSWORD_MISMATCH');
  if (!row || isLocked(row)) throw mismatch;
  if (!(await verifyPassword(row.passwordHash, body.currentPassword))) {
    await recordFailure(db, req, user.id, 'PASSWORD_CHANGE_FAIL');
    throw mismatch;
  }
  const passwordHash = await hashPassword(body.newPassword);
  await db.transaction(async (tx) => {
    const changed = await tx
      .update(users)
      .set({
        passwordHash,
        mustChangePassword: false,
        temporaryPasswordExpiresAt: null,
        failedLoginCount: 0,
        version: sql`${users.version} + 1`,
      })
      .where(and(eq(users.id, user.id), eq(users.passwordHash, row.passwordHash), notLocked))
      .returning({ id: users.id });
    if (changed.length === 0) throw mismatch; // 그 사이 다른 곳에서 비밀번호가 바뀌었거나 계정이 잠겼다.
    await tx.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, sessionId)));
    await writeAudit(tx, req, { action: 'PASSWORD_CHANGE', entityType: 'user', entityId: user.id });
  });
}

/** 화면 표시 설정이라 감사 대상이 아니고, 마지막에 저장한 값이 이기면 되므로 version도 보지 않는다. */
export async function updatePreferences(db: Db, userId: number, body: Partial<Preferences>) {
  await db.update(users).set(body).where(eq(users.id, userId));
}
