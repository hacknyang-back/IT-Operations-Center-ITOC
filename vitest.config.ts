import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/api/test/**/*.test.ts', 'packages/**/*.test.ts', 'scripts/**/*.test.ts'],
    // 모든 파일이 itoc_test 하나를 공유한다.
    fileParallelism: false,
    globalSetup: './apps/api/test/global-setup.ts',
  },
});
