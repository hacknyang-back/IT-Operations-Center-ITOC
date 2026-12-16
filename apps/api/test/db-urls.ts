import { requireEnv } from '../src/env.ts';

export const testOwnerUrl = requireEnv('TEST_DATABASE_URL');

// 운영과 같은 권한으로 검증하도록 앱은 itoc_app 계정으로 테스트 DB에 접속한다.
const appUrl = new URL(requireEnv('DATABASE_URL'));
appUrl.pathname = new URL(testOwnerUrl).pathname;
export const testAppUrl = appUrl.href;
