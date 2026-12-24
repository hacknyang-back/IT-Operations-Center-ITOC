import { type ErrorCode, errorResponse, ERRORS, isErrorCode } from '@itoc/shared';
import type { z } from 'zod';
import i18n from '@/i18n';

export class ApiError extends Error {
  readonly code: ErrorCode;
  readonly details: unknown;
  constructor(code: ErrorCode, details?: unknown) {
    super(ERRORS[code].ko);
    this.code = code;
    this.details = details;
  }
}

/**
 * 이 탭이 아는 로그인과 서버의 로그인이 달라졌을 수 있는 오류. 다른 탭에서 권한이 다른 사람으로
 * 로그인하면 서버가 토큰보다 권한을 먼저 보고 거부하므로 FORBIDDEN도 넣는다.
 */
export const isSessionError = (err: unknown): err is ApiError =>
  err instanceof ApiError &&
  ['UNAUTHENTICATED', 'CSRF_INVALID', 'FORBIDDEN', 'PASSWORD_CHANGE_REQUIRED'].includes(err.code);

/** 대상이 없어졌거나 더 볼 수 없게 됐다. */
export const isGone = (err: unknown) =>
  err instanceof ApiError && ['NOT_FOUND', 'FORBIDDEN'].includes(err.code);

/** 현재 언어로 된 오류 문구. 예상하지 못한 오류의 내부 메시지는 보여 주지 않는다. */
export function errorText(err: unknown): string {
  if (!(err instanceof ApiError)) return i18n.t('unknownError');
  return ERRORS[err.code][i18n.language === 'en' ? 'en' : 'ko'];
}

/** nginx가 API에 넘기지 않고 거절한 까닭 */
const PROXY_ERRORS: Partial<Record<number, ErrorCode>> = {
  413: 'FILE_TOO_LARGE',
  429: 'TOO_MANY_REQUESTS',
};

let csrfToken = '';
export function setCsrfToken(token: string) {
  csrfToken = token;
}

async function request(method: string, path: string, body?: unknown): Promise<unknown> {
  const form = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        ...(body !== undefined && !form && { 'content-type': 'application/json' }),
        ...(method !== 'GET' && { 'x-csrf-token': csrfToken, 'x-itoc-client': 'web' }),
      },
      body: body === undefined ? undefined : form ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('NETWORK');
  }
  // 프록시(nginx·Vite)가 만든 오류와 204는 JSON이 아니다.
  const json: unknown = await res.json().catch(() => null);
  if (res.ok) return json;
  const parsed = errorResponse.safeParse(json);
  if (!parsed.success) throw new ApiError(PROXY_ERRORS[res.status] ?? 'NETWORK');
  const { code, details } = parsed.data.error;
  throw new ApiError(isErrorCode(code) ? code : 'BAD_REQUEST', details);
}

export async function apiGet<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  return schema.parse(await request('GET', path));
}

/** 응답 본문이 필요하면 schema를 넘긴다. */
export async function apiSend(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<void>;
export async function apiSend<T extends z.ZodType>(
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE',
  path: string,
  body: unknown,
  schema: T,
): Promise<z.infer<T>>;
export async function apiSend(method: string, path: string, body?: unknown, schema?: z.ZodType) {
  const json = await request(method, path, body);
  return schema?.parse(json);
}
