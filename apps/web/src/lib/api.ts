import { errorResponse } from '@itoc/shared';
import type { z } from 'zod';

/** API 응답을 공용 스키마로 검증해 돌려준다. 실패하면 화면에 그대로 보여줄 한국어 메시지를 던진다. */
export async function apiGet<T extends z.ZodType>(path: string, schema: T): Promise<z.infer<T>> {
  let res: Response;
  try {
    res = await fetch(path);
  } catch (cause) {
    throw new Error('서버에 연결할 수 없습니다.', { cause });
  }
  // 프록시(nginx·Vite)가 만든 오류는 JSON이 아닐 수 있다.
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const parsed = errorResponse.safeParse(body);
    throw new Error(parsed.success ? parsed.data.error.message : '서버에 연결할 수 없습니다.');
  }
  return schema.parse(body);
}
