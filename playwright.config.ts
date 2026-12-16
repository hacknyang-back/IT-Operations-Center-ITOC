import { defineConfig, devices } from '@playwright/test';
import { E2E_PASSWORD } from './e2e/helpers.ts';

// pnpm dev(3000/5173)와 함께 실행할 수 있도록 다른 포트를 쓴다.
const API_PORT = '3100';
const WEB_URL = 'http://localhost:5174';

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
        COOKIE_SECURE: 'false',
        SEED_PASSWORD: E2E_PASSWORD,
      },
    },
    {
      command: 'pnpm --filter @itoc/web dev --host localhost --port 5174',
      url: WEB_URL,
      env: { API_PORT },
    },
  ],
});
