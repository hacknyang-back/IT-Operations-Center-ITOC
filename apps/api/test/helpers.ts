import { randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { UserRole } from '@itoc/shared';
import { type AppOptions, buildApp } from '../src/app.ts';
import { createDb, type Db } from '../src/db/client.ts';
import { employees, users } from '../src/db/schema.ts';
import { createSession, csrfTokenFor, SESSION_COOKIE } from '../src/plugins/auth.ts';
import { testAppUrl, testOwnerUrl } from './db-urls.ts';

function connect(url: string) {
  return createDb(url, (err) => {
    throw err;
  });
}
export const connectApp = () => connect(testAppUrl);
export const connectOwner = () => connect(testOwnerUrl);

/** 테스트끼리 겹치지 않는 IT팀 계정을 만든다. */
export async function createUser(
  db: Db,
  values: Partial<typeof users.$inferInsert> & { role?: UserRole } = {},
) {
  const key = randomUUID();
  const [user] = await db
    .insert(users)
    .values({
      loginId: key,
      name: '테스트',
      role: 'AGENT',
      passwordHash: 'x',
      mustChangePassword: false,
      ...values,
    })
    .returning();
  if (!user) throw new Error('사용자를 만들지 못했습니다.');
  return user;
}

export async function createEmployee(db: Db, values: Partial<typeof employees.$inferInsert> = {}) {
  const [employee] = await db
    .insert(employees)
    .values({ employeeNo: randomUUID().slice(0, 8), name: '김직원', ...values })
    .returning();
  if (!employee) throw new Error('직원을 만들지 못했습니다.');
  return employee;
}

export const attachmentDir = mkdtempSync(join(tmpdir(), 'itoc-test-'));
export const sessionSecret = 'test-secret-test-secret-test-secret';

export const testOptions: AppOptions = {
  databaseUrl: testAppUrl,
  attachmentDir,
  sessionSecret,
  cookieSecure: true,
};
export const buildTestApp = (options: Partial<AppOptions> = {}) =>
  buildApp({ ...testOptions, ...options });

/** 로그인 과정을 거치지 않고 세션을 만들어, 요청에 붙일 헤더를 돌려준다. */
export async function sessionHeaders(db: Db, userId: number) {
  const { token } = await createSession(db, userId);
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    'x-csrf-token': csrfTokenFor(token, sessionSecret),
  };
}
