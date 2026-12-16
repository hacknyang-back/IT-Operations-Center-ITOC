import type { ChangePasswordRequest, LoginRequest } from '@itoc/shared';
import { and, eq, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import { departments, sessions, users } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { hashPassword, verifyPassword } from '../../lib/password.ts';
import { createSession, requireSession } from '../../plugins/auth.ts';

const MAX_FAILURES = 5;
const LOCK_MINUTES = 10;

// 없는 아이디도 같은 시간이 걸리도록 비교할 해시
const dummyHash = await hashPassword('존재하지 않는 계정');

const invalidCredentials = () =>
  new AppError(401, 'INVALID_CREDENTIALS', '아이디 또는 비밀번호가 올바르지 않습니다.');
const accountLocked = () =>
  new AppError(
    423,
    'ACCOUNT_LOCKED',
    `로그인에 ${MAX_FAILURES}회 실패해 계정이 잠겼습니다. ${LOCK_MINUTES}분 뒤에 다시 시도해 주세요.`,
  );

async function recordFailure(db: Db, req: FastifyRequest, userId: number) {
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
    const target = { entityType: 'user', entityId: userId };
    await writeAudit(tx, req, { action: 'LOGIN_FAIL', ...target });
    if (row?.count === MAX_FAILURES)
      await writeAudit(tx, req, { action: 'ACCOUNT_LOCK', ...target });
  });
}

export async function login(db: Db, req: FastifyRequest, { loginId, password }: LoginRequest) {
  const [found] = await db
    .select({ user: users, departmentName: departments.name })
    .from(users)
    .leftJoin(departments, eq(departments.id, users.departmentId))
    .where(eq(users.loginId, loginId));
  const user = found?.user;

  if (user?.isActive && user.lockedUntil && user.lockedUntil > new Date()) throw accountLocked();
  const matches = await verifyPassword(user?.passwordHash ?? dummyHash, password);
  if (!user?.isActive) {
    // 아이디 칸에 비밀번호를 잘못 넣는 일이 있어 입력값은 기록하지 않는다.
    await writeAudit(db, req, {
      action: 'LOGIN_FAIL',
      entityType: 'user',
      entityId: user?.id,
      after: { reason: user ? 'INACTIVE' : 'UNKNOWN_LOGIN_ID' },
    });
    throw invalidCredentials();
  }
  if (!matches) {
    await recordFailure(db, req, user.id);
    throw invalidCredentials();
  }

  const session = await db.transaction(async (tx) => {
    // 확인하는 사이에 다른 시도로 잠겼다면 맞는 비밀번호라도 통과시키지 않는다.
    const unlocked = await tx
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() })
      .where(
        and(
          eq(users.id, user.id),
          or(isNull(users.lockedUntil), lte(users.lockedUntil, sql`now()`)),
        ),
      )
      .returning({ id: users.id });
    if (unlocked.length === 0) throw accountLocked();
    await writeAudit(tx, req, {
      action: 'LOGIN',
      entityType: 'user',
      entityId: user.id,
      actor: user,
    });
    return createSession(tx, user.id, { ip: req.ip, userAgent: req.headers['user-agent'] });
  });
  return { ...session, user: { ...user, departmentName: found?.departmentName ?? null } };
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
  const [row] = await db
    .select({ passwordHash: users.passwordHash })
    .from(users)
    .where(eq(users.id, user.id));
  if (!row || !(await verifyPassword(row.passwordHash, body.currentPassword))) {
    throw new AppError(400, 'CURRENT_PASSWORD_MISMATCH', '현재 비밀번호가 올바르지 않습니다.');
  }
  if (body.newPassword === body.currentPassword) {
    throw new AppError(400, 'PASSWORD_UNCHANGED', '현재 비밀번호와 다른 비밀번호를 입력해 주세요.');
  }
  const passwordHash = await hashPassword(body.newPassword);
  await db.transaction(async (tx) => {
    await tx
      .update(users)
      .set({ passwordHash, mustChangePassword: false, version: sql`${users.version} + 1` })
      .where(eq(users.id, user.id));
    await tx.delete(sessions).where(and(eq(sessions.userId, user.id), ne(sessions.id, sessionId)));
    await writeAudit(tx, req, { action: 'PASSWORD_CHANGE', entityType: 'user', entityId: user.id });
  });
}
