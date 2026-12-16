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
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  })
  .parse(process.env);
