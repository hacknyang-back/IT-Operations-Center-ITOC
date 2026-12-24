import {
  type createUserRequest,
  TEMPORARY_PASSWORD_HOURS,
  type updateUserRequest,
} from '@itoc/shared';
import { and, asc, count, desc, eq } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { employees, sessions, tickets, users } from '../../db/schema.ts';
import { newAccessCode } from '../../lib/access-code.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { diff } from '../../lib/history.ts';
import { hashPassword } from '../../lib/password.ts';
import { requireSession } from '../../plugins/auth.ts';
import { isOpenTicket } from '../tickets/filter.ts';
import { revokeAccessCodes, type Tx } from '../tickets/service.ts';

const selectUsers = (db: Pick<Db, 'select'>) =>
  db
    .select({
      id: users.id,
      loginId: users.loginId,
      name: users.name,
      role: users.role,
      employeeId: users.employeeId,
      employeeNo: employees.employeeNo,
      employeeName: employees.name,
      isActive: users.isActive,
      mustChangePassword: users.mustChangePassword,
      lockedUntil: users.lockedUntil,
      lastLoginAt: users.lastLoginAt,
      openCount: count(tickets.id),
      version: users.version,
    })
    .from(users)
    .leftJoin(employees, eq(employees.id, users.employeeId))
    .leftJoin(tickets, and(eq(tickets.assigneeId, users.id), isOpenTicket()))
    .groupBy(users.id, employees.id)
    .$dynamic();

async function newTemporaryPassword() {
  const temporaryPassword = newAccessCode();
  const credentials = {
    passwordHash: await hashPassword(temporaryPassword),
    mustChangePassword: true,
    temporaryPasswordExpiresAt: new Date(Date.now() + TEMPORARY_PASSWORD_HOURS * 3_600_000),
  };
  return { temporaryPassword, credentials };
}

/** IT팀 계정은 몇 명뿐이라 나누어 보내지 않는다. */
export const listUsers = (db: Db) =>
  selectUsers(db).orderBy(desc(users.isActive), asc(users.name), users.id);

/** 감사 로그에 남길 값. 비밀번호와 해시는 넣지 않는다. */
async function snapshot(tx: Tx, userId: number) {
  const [row] = await selectUsers(tx).where(eq(users.id, userId));
  if (!row) throw new AppError('NOT_FOUND');
  const { loginId, name, role, employeeNo, isActive } = row;
  return { loginId, name, role, employeeNo, accountActive: isActive };
}

/**
 * 계정을 바꾸는 작업을 한 줄로 세운다. 관리자 행을 모두 잠그고 본인이 아직 관리자인지 다시 확인하므로,
 * 두 관리자가 동시에 서로를 내려도 한쪽만 성공해 관리자가 0명이 되지 않는다.
 */
async function lockAdmins(tx: Tx, req: FastifyRequest) {
  const { user } = requireSession(req);
  const admins = await tx
    .select({ id: users.id })
    .from(users)
    .where(and(eq(users.role, 'ADMIN'), eq(users.isActive, true)))
    .orderBy(users.id)
    .for('update');
  if (!admins.some((a) => a.id === user.id)) throw new AppError('FORBIDDEN');
  return user.id;
}

async function lockUser(tx: Tx, userId: number, version: number) {
  const [row] = await tx.select().from(users).where(eq(users.id, userId)).for('update');
  if (!row) throw new AppError('NOT_FOUND');
  if (row.version !== version) throw new AppError('VERSION_CONFLICT');
  return row;
}

export async function createUser(
  db: Db,
  req: FastifyRequest,
  body: z.output<typeof createUserRequest>,
) {
  const { temporaryPassword, credentials } = await newTemporaryPassword();
  return db.transaction(async (tx) => {
    await lockAdmins(tx, req);
    const [row] = await tx
      .insert(users)
      .values({ ...body, ...credentials })
      .returning({ id: users.id });
    if (!row) throw new Error('계정을 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'USER_CREATE',
      entityType: 'user',
      entityId: row.id,
      after: await snapshot(tx, row.id),
    });
    return { loginId: body.loginId, temporaryPassword };
  });
}

export function updateUser(
  db: Db,
  req: FastifyRequest,
  userId: number,
  { version, ...fields }: z.output<typeof updateUserRequest>,
) {
  return db.transaction(async (tx) => {
    const me = await lockAdmins(tx, req);
    await lockUser(tx, userId, version);
    if (userId === me && (fields.role !== 'ADMIN' || !fields.isActive))
      throw new AppError('OWN_ACCOUNT');
    const before = await snapshot(tx, userId);
    await tx
      .update(users)
      .set({ ...fields, version: version + 1 })
      .where(eq(users.id, userId));
    if (!fields.isActive) await tx.delete(sessions).where(eq(sessions.userId, userId));
    if ((before.accountActive && !fields.isActive) || before.role !== fields.role)
      await revokeAccessCodes(tx, requireSession(req).user, userId);
    const changed = diff(before, await snapshot(tx, userId));
    if (changed)
      await writeAudit(tx, req, {
        action: 'USER_UPDATE',
        entityType: 'user',
        entityId: userId,
        ...changed,
      });
  });
}

/** 새 임시 비밀번호를 준다. 잠금을 풀고, 열려 있던 로그인은 모두 끊는다. */
export async function resetPassword(db: Db, req: FastifyRequest, userId: number, version: number) {
  const { temporaryPassword, credentials } = await newTemporaryPassword();
  return db.transaction(async (tx) => {
    const me = await lockAdmins(tx, req);
    const { loginId } = await lockUser(tx, userId, version);
    if (userId === me) throw new AppError('OWN_ACCOUNT');
    await tx
      .update(users)
      .set({
        ...credentials,
        failedLoginCount: 0,
        lockedUntil: null,
        version: version + 1,
      })
      .where(eq(users.id, userId));
    await tx.delete(sessions).where(eq(sessions.userId, userId));
    await writeAudit(tx, req, { action: 'PASSWORD_RESET', entityType: 'user', entityId: userId });
    return { loginId, temporaryPassword };
  });
}
