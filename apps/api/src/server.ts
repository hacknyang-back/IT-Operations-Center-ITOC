import { buildApp } from './app.ts';
import { config } from './config.ts';
import { logger } from './lib/logger.ts';
import { deleteExpiredRequesterSessions } from './modules/intake/access.ts';
import { autoCloseTickets } from './modules/tickets/service.ts';

const app = buildApp(
  {
    databaseUrl: config.DATABASE_URL,
    attachmentDir: config.ATTACHMENT_DIR,
    sessionSecret: config.SESSION_SECRET,
    cookieSecure: config.COOKIE_SECURE,
    rateLimitOff: config.RATE_LIMIT_OFF,
  },
  { logger },
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close());
}

/** 자동 종결을 1시간까지 줄일 수 있으므로, 정한 시각에서 크게 늦지 않게 자주 본다. */
const FIVE_MINUTES = 300_000;
const housekeeping = async () => {
  try {
    const n = await autoCloseTickets(app.db);
    if (n > 0) app.log.info(`요청자 무응답으로 ${n}건을 종결했습니다.`);
    await deleteExpiredRequesterSessions(app.db);
  } catch (err) {
    app.log.error(err, '정기 작업 실패');
  }
};
const timer = setInterval(() => void housekeeping(), FIVE_MINUTES);
app.addHook('onClose', async () => clearInterval(timer));

try {
  await app.listen({ host: config.APP_HOST, port: config.PORT });
} catch (err) {
  app.log.error(err, '기동 실패');
  await app.close();
  process.exitCode = 1;
}
