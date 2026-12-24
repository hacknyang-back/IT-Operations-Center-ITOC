import { defineConfig, devices } from '@playwright/test';
import { E2E_PASSWORD } from './e2e/helpers.ts';

// 빌드 결과를 운영 nginx 설정(HTTPS·CSP) 뒤에서 검사한다. pnpm dev(3001/5173)와 함께 실행할 수 있다.
const API_PORT = '3100';
const WEB_PORT = '5174';
const WEB_URL = `https://localhost:${WEB_PORT}`;

export default defineConfig({
  projects: [
    {
      name: 'e2e',
      testDir: './e2e',
      // 보안 점검 04는 nginx의 주소별 제한을 빼고 띄우므로, 그 제한을 확인하는 시험은 pnpm test:e2e에서만 돈다.
      testIgnore: process.env.ITOC_ZAP ? 'gateway.spec.ts' : [],
      // ZAP은 실시간 연결을 전달하지 못한다. e2e/helpers.ts의 LIVE 참고.
      grepInvert: process.env.ITOC_ZAP ? /@live/ : undefined,
    },
    { name: 'ui-audit', testDir: './scripts', testMatch: 'ui-audit.ts' },
    // 보안 점검 04. scripts/security/run-all.sh가 ZAP 프록시를 켜고 실행한다.
    {
      name: 'dast',
      testDir: './scripts/security',
      testMatch: 'zap.ts',
      dependencies: ['e2e'],
    },
  ],
  forbidOnly: true,
  workers: 1, // 모든 시나리오가 itoc_test 하나를 공유한다.
  use: {
    ...devices['Desktop Chrome'],
    baseURL: WEB_URL,
    ignoreHTTPSErrors: true, // 시험용 사내 CA
    ...(process.env.ITOC_ZAP && {
      proxy: { server: process.env.ITOC_ZAP },
      // Chromium은 localhost를 프록시에 보내지 않는다.
      launchOptions: { args: ['--proxy-bypass-list=<-loopback>'] },
    }),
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
        // 보안 점검(ZAP)은 한 IP에서 공격하므로 제한을 끈다. 제한 동작은 Vitest가 확인한다.
        RATE_LIMIT_OFF: process.env.ITOC_ZAP ? 'true' : 'false',
      },
    },
    {
      command: `pnpm --filter @itoc/web build && scripts/preview-nginx.sh ${WEB_PORT} ${API_PORT}`,
      url: WEB_URL,
      env: { ...(process.env.ITOC_ZAP && { RATE_LIMIT_OFF: 'true' }) },
      ignoreHTTPSErrors: true,
      gracefulShutdown: { signal: 'SIGTERM', timeout: 5_000 },
    },
  ],
});
