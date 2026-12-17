import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [
    // 라우터 플러그인은 반드시 react()보다 앞에 와야 한다.
    tanstackRouter({ target: 'react', autoCodeSplitting: true }),
    react(),
    tailwindcss(),
  ],
  resolve: { alias: { '@': new URL('./src', import.meta.url).pathname } },
  // 기본값 assets는 장비 대장 화면 주소(/assets/:id)와 겹쳐 새로고침하면 404가 된다.
  build: { assetsDir: 'static' },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      // xfwd: 감사 로그와 속도 제한이 실제 접속 IP를 쓰도록 전달한다.
      '/api': { target: `http://127.0.0.1:${process.env.API_PORT ?? 3001}`, xfwd: true },
    },
    // 기본값은 저장소 전체라서 사내망에 .data/(첨부 파일)까지 노출된다.
    fs: {
      allow: [
        '.',
        '../../packages/shared',
        '../../packages/hacknyang-shared-foundation',
        '../../node_modules',
      ],
    },
  },
});
