import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  forbidOnly: true,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:5173',
    viewport: { width: 1366, height: 768 },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'pnpm dev',
    // 프록시를 거쳐 API와 DB까지 준비된 뒤에 시작한다.
    url: 'http://localhost:5173/api/health',
    reuseExistingServer: true,
  },
});
