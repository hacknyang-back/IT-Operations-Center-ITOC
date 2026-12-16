import { errorResponse } from '@itoc/shared';
import type { z } from 'zod';

/** message는 화면에 그대로 보여줄 수 있는 한국어다. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let csrfToken = '';
export function setCsrfToken(token: string) {
  csrfToken = token;
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined && { 'content-type': 'application/json' }),
        ...(method !== 'GET' && { 'x-csrf-token': csrfToken }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', '서버에 연결할 수 없습니다.');
  }
  // 프록시(nginx·Vite)가 만든 오류와 204는 JSON이 아니다.
  const json: unknown = await res.json().catch(() => null);
  if (res.ok) return json;
  const parsed = errorResponse.safeParse(json);
  if (parsed.success) {
    throw new ApiError(res.status, parsed.data.error.code, parsed.data.error.message);
  }
  throw new ApiError(res.status, 'BAD_GATEWAY', '서버에 연결할 수 없습니다.');
}

export async function apiGet<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  return schema.parse(await request('GET', path));
}

/** 응답 본문이 필요하면 schema를 넘긴다. */
export async function apiPost(path: string, body?: unknown): Promise<void>;
export async function apiPost<T extends z.ZodType>(
  path: string,
  body: unknown,
  schema: T,
): Promise<z.infer<T>>;
export async function apiPost(path: string, body?: unknown, schema?: z.ZodType) {
  const json = await request('POST', path, body);
  return schema?.parse(json);
}
