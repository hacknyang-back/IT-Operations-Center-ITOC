// 운영 최초 설치에서 deploy/install.sh가 한 번 실행한다. 사용자가 있는 DB에는 아무것도 하지 않는다.
// 기본은 예시 데이터, --empty는 관리자 계정 하나만 있는 빈 상태로 시작한다.
import { count } from 'drizzle-orm';
import { requireEnv } from '../env.ts';
import { hashPassword } from '../lib/password.ts';
import { createDb } from './client.ts';
import { appSettings, users } from './schema.ts';
import { seedDatabase } from './seed.ts';

/** 첫 로그인에서 비밀번호를 바꿔야 하는 관리자 하나를 만들고 실제 데이터 모드로 바꾼다. */
export async function createFirstAdmin(ownerUrl: string, password: string) {
  const db = createDb(ownerUrl, (err) => {
    throw err;
  });
  try {
    const passwordHash = await hashPassword(password);
    await db.transaction(async (tx) => {
      const [existing] = await tx.select({ n: count() }).from(users);
      if (existing?.n) throw new Error('이미 사용자가 있는 DB입니다.');
      await tx
        .insert(users)
        .values({ loginId: 'admin', name: '관리자', role: 'ADMIN', passwordHash });
      await tx.update(appSettings).set({ dataMode: 'LIVE' });
    });
  } finally {
    await db.$client.end();
  }
}

if (import.meta.main) {
  const url = requireEnv('DATABASE_OWNER_URL');
  // ADMIN_PASSWORD, LEAD_PASSWORD, AGENT01_PASSWORD처럼 계정마다 따로 받는다.
  const passwordOf = (loginId: string) => requireEnv(`${loginId.toUpperCase()}_PASSWORD`);
  if (process.argv.includes('--empty')) await createFirstAdmin(url, passwordOf('admin'));
  else await seedDatabase(url, { passwordOf });
  process.stdout.write('최초 데이터 준비 완료\n');
}
