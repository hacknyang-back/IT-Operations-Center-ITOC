import type { FastifyServerOptions } from 'fastify';
import { DatabaseError } from 'pg';
import { DrizzleQueryError } from 'drizzle-orm';

type Described = { type: string; message: string; stack: string; [key: string]: unknown };

const frames = (stack = '') =>
  stack
    .split('\n')
    .filter((line) => /^\s+at /.test(line))
    .join('\n');

/**
 * DB 오류의 문구, detail, params에는 저장하려던 이름·전화번호·해시가 들어 있다.
 * SQL 문장(값은 $1로 빠져 있음), SQLSTATE, 제약·표·열 이름, 호출 위치만 남긴다.
 */
function describe(err: Error): Described {
  const { cause } = err;
  const common = {
    type: err.name,
    stack: frames(err.stack),
    ...(cause instanceof Error && { cause: describe(cause) }),
  };
  if (err instanceof DrizzleQueryError)
    return { ...common, message: 'DB 쿼리 실패', query: err.query };
  if (err instanceof DatabaseError) {
    const { code, constraint, table, column, routine } = err;
    return { ...common, message: `SQLSTATE ${code}`, code, constraint, table, column, routine };
  }
  return { ...common, message: err.message, code: (err as { code?: unknown }).code };
}

export const logger = {
  serializers: { err: describe },
  hooks: {
    // pino는 문구를 따로 주지 않으면 err.message를 msg로 쓴다. 그 문구에도 값이 들어 있다.
    logMethod(args, method) {
      const [first, message = '오류', ...rest] = args as unknown[] as [
        unknown,
        string?,
        ...unknown[],
      ];
      if (first instanceof Error) method.apply(this, [{ err: first }, message, ...rest]);
      else method.apply(this, args);
    },
  },
} satisfies FastifyServerOptions['logger'];
