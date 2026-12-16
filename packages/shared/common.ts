import { z } from 'zod';

/** 서버의 Date와 JSON의 문자열을 모두 받아 Date로 돌려준다. */
export const timestamp = z.coerce.date();
/** YYYY-MM-DD (Asia/Seoul 기준 날짜) */
export const day = z.iso.date();
export const id = z.coerce.number().int().positive();
export const idParams = z.object({ id });
export const version = z.int().positive();

/** URL의 'true'/'false' 문자열과 화면 라우터의 boolean을 모두 받는다. */
export const flag = z.union([z.boolean(), z.stringbool()]);

/** 앞뒤 공백을 뺀 필수 문자열 */
export const line = (max = 200) => z.string().trim().min(1).max(max);
/** 빈 문자열은 NULL로 저장한다. */
export const optionalLine = (max = 200) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullish();

export const paging = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const listOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), total: z.int() });

/** 선택 목록에 쓰는 직원 */
export const person = z.object({
  id: z.int(),
  employeeNo: z.string(),
  name: z.string(),
  departmentName: z.string().nullable(),
});
export type Person = z.infer<typeof person>;
