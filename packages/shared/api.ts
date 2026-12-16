import { z } from 'zod';
import { USER_ROLES } from './enums.ts';

export const healthResponse = z.object({
  status: z.literal('ok'),
  dbTime: z.iso.datetime(),
});

export const errorResponse = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.unknown().optional(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponse>;

export const loginRequest = z.object({
  loginId: z.string().trim().min(1, '아이디를 입력해 주세요.').max(64),
  password: z.string().min(1, '비밀번호를 입력해 주세요.').max(128),
});
export type LoginRequest = z.infer<typeof loginRequest>;

export const changePasswordRequest = z.object({
  currentPassword: z.string().min(1, '현재 비밀번호를 입력해 주세요.').max(128),
  newPassword: z.string().min(10, '새 비밀번호는 10자 이상이어야 합니다.').max(128),
});
export type ChangePasswordRequest = z.infer<typeof changePasswordRequest>;

export const currentUser = z.object({
  id: z.int(),
  loginId: z.string(),
  name: z.string(),
  role: z.enum(USER_ROLES),
  departmentName: z.string().nullable(),
  mustChangePassword: z.boolean(),
});
export type CurrentUser = z.infer<typeof currentUser>;

/** csrfToken은 변경 요청(POST·PATCH·DELETE 등)의 x-csrf-token 헤더로 보낸다. */
export const sessionResponse = z.object({ user: currentUser, csrfToken: z.string() });
export type SessionResponse = z.infer<typeof sessionResponse>;
