import { buildApp } from './app.ts';
import { config } from './config.ts';

const app = buildApp(
  {
    databaseUrl: config.DATABASE_URL,
    sessionSecret: config.SESSION_SECRET,
    cookieSecure: config.COOKIE_SECURE,
  },
  { logger: true },
);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close());
}

try {
  await app.listen({ host: config.APP_HOST, port: config.PORT });
} catch (err) {
  app.log.error(err);
  await app.close();
  process.exitCode = 1;
}
