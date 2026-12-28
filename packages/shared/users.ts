import { z } from 'zod';
import { day, id, line, listOf, optionalLine, paging, timestamp, version } from './common.ts';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, MAX_AUTO_CLOSE_HOURS, USER_ROLES } from './enums.ts';

export const userListItem = z.object({
  id: z.int(),
  loginId: z.string(),
  name: z.string(),
  role: z.enum(USER_ROLES),
  employeeId: z.int().nullable(),
  employeeNo: z.string().nullable(),
  employeeName: z.string().nullable(),
  isActive: z.boolean(),
  mustChangePassword: z.boolean(),
  lockedUntil: timestamp.nullable(),
  lastLoginAt: timestamp.nullable(),
  /** 배정받고 아직 끝나지 않은 건수 */
  openCount: z.int(),
  version: z.int(),
});
export type UserListItem = z.infer<typeof userListItem>;

const fields = z.object({
  name: line(50),
  role: z.enum(USER_ROLES),
  employeeId: id.nullish(),
});
export const createUserRequest = fields.extend({
  loginId: z
    .string()
    .trim()
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$/,
      '영문·숫자·점·밑줄·하이픈으로 3자 이상 적어 주세요.',
    ),
});
export const updateUserRequest = fields.extend({ isActive: z.boolean(), version });

/** 임시 비밀번호는 이 응답에서 한 번만 나온다. */
export const temporaryPasswordResponse = z.object({
  loginId: z.string(),
  temporaryPassword: z.string(),
});
export type TemporaryPassword = z.infer<typeof temporaryPasswordResponse>;

export const settings = z.object({
  autoCloseHours: z.int().min(1).max(MAX_AUTO_CLOSE_HOURS),
  /** 사고가 났을 때 직원이 걸 IT팀 전화. 정하지 않았으면 화면이 번호 없이 안내한다. */
  helpPhone: z.string().nullable(),
});
/** from은 화면에서 본 지금 값. 그 사이 다른 관리자가 바꿨으면 409로 거부한다. */
export const updateSettingsRequest = settings
  .pick({ autoCloseHours: true })
  .extend({ from: z.int() });
export const updateHelpPhoneRequest = z.object({
  helpPhone: optionalLine(50).transform((v) => v ?? null),
  from: z.string().nullable(),
});

export const auditListQuery = paging.extend({
  from: day.optional(),
  to: day.optional(),
  action: z.enum(AUDIT_ACTIONS).optional(),
  actorId: id.optional(),
  entityType: z.enum(AUDIT_ENTITIES).optional(),
  entityId: z.coerce.string().trim().min(1).max(50).optional(),
});
export type AuditListQuery = z.infer<typeof auditListQuery>;

export const auditListItem = z.object({
  id: z.int(),
  createdAt: timestamp,
  // 과거 기록에는 지금 쓰지 않는 값이 있을 수 있다.
  action: z.string(),
  actorId: z.int().nullable(),
  actorName: z.string().nullable(),
  actorRole: z.string().nullable(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  /** 자산번호·이름처럼 사람이 알아보는 값. 대상이 지워졌으면 null */
  entityLabel: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  ipAddress: z.string().nullable(),
});
export const auditListResponse = listOf(auditListItem).extend({
  /** 조건에 쓸 행위자 목록(사용하지 않는 계정 포함) */
  actors: z.array(z.object({ id: z.int(), name: z.string(), loginId: z.string() })),
});
