import { defineConfig, devices } from '@playwright/test';
import { E2E_PASSWORD } from './e2e/helpers.ts';

// 빌드 결과를 운영 nginx 설정(HTTPS·CSP) 뒤에서 검사한다. pnpm dev(3001/5173)와 함께 실행할 수 있다.
const API_PORT = '3100';
const WEB_PORT = '5174';
const WEB_URL = `https://localhost:${WEB_PORT}`;

export default defineConfig({
  projects: [
    { name: 'e2e', testDir: './e2e' },
    { name: 'ui-audit', testDir: './scripts', testMatch: 'ui-audit.ts' },
  ],
  forbidOnly: true,
  workers: 1, // 모든 시나리오가 itoc_test 하나를 공유한다.
  use: {
    ...devices['Desktop Chrome'],
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true, // 시험용 사내 CA
    viewport: { width: 1366, height: 768 },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node apps/api/test/e2e-server.ts',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: {
        PORT: API_PORT,
        APP_HOST: '127.0.0.1',
        COOKIE_SECURE: 'true',
        SEED_PASSWORD: E2E_PASSWORD,
      },
    },
    {
      command: `pnpm --filter @itoc/web build && scripts/preview-nginx.sh ${WEB_PORT} ${API_PORT}`,
      url: WEB_URL,
      ignoreHTTPSErrors: true,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
