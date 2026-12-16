import { existsSync } from 'node:fs';

// 운영(systemd)은 EnvironmentFile로 주입하므로 .env가 없다. 이미 설정된 값은 덮어쓰지 않는다.
const envFile = new URL('../../../.env', import.meta.url).pathname;
if (existsSync(envFile)) process.loadEnvFile(envFile);

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`환경변수 ${name}이(가) 설정되지 않았습니다.`);
  return value;
}
