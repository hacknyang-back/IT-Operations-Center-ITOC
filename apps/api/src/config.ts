import './env.ts';
import { z } from 'zod';

export const config = z
  .object({
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
    APP_HOST: z.string().default('127.0.0.1'),
    ATTACHMENT_DIR: z.string().startsWith('/'),
    SESSION_SECRET: z.string().min(32),
    // 개발에서 HTTP로 접속할 때만 false로 둔다.
    COOKIE_SECURE: z.stringbool().default(true),
    // 속도 제한을 끈다. 동적 보안 점검(ZAP)이 한 IP에서 공격하므로 시험 서버에서만 쓴다. 운영(NODE_ENV=production)에서는 기동하지 않는다.
    RATE_LIMIT_OFF: z.stringbool().default(false),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .parse(process.env);
