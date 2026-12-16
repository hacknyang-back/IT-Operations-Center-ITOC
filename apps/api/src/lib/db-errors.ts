/** Drizzle이 감싼 PostgreSQL 오류. 메시지는 한국어라 비교하지 않고 SQLSTATE와 제약 이름으로 구분한다. */
export function dbError(err: unknown): { code?: string; constraint?: string } {
  const cause = err instanceof Error ? err.cause : undefined;
  return cause instanceof Error ? (cause as { code?: string; constraint?: string }) : {};
}

export const FOREIGN_KEY_VIOLATION = '23503';
