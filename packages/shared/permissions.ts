import type { UserRole } from './enums.ts';

const STAFF: readonly UserRole[] = ['AGENT', 'LEAD', 'ADMIN'];

/** DESIGN.md 4장 권한 매트릭스(IT팀 계정). 행 단위 범위(민감 요청 등)는 각 서비스의 쿼리에서 추가로 거른다. */
export const PERMISSIONS = {
  'ticket.readAll': STAFF, // 민감 요청은 배정자·팀장·관리자만
  'ticket.work': STAFF,
  'ticket.internalNote': STAFF,
  'ticket.createInternal': STAFF,
  'dashboard.read': STAFF,
  'report.create': STAFF, // 담당자는 본인 실적만
  'employee.read': STAFF,
  'employee.write': ['ADMIN'],
  'asset.read': STAFF,
  'asset.write': ['ADMIN'],
  'network.read': STAFF,
  'network.write': ['ADMIN'],
  'user.manage': ['ADMIN'],
  'audit.read': ['LEAD', 'ADMIN'],
  'ai.read': STAFF,
  'ai.manage': ['LEAD', 'ADMIN'], // 스킬 승인, 개발자 PC 토큰, 점검 결과를 장비와 잇기
} as const satisfies Record<string, readonly UserRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: UserRole, permission: Permission): boolean {
  const roles: readonly UserRole[] = PERMISSIONS[permission];
  return roles.includes(role);
}
