// DB enum, API 검증, 화면 표시가 모두 이 목록을 쓴다.
/** 로그인 계정은 IT팀뿐이다. 직원은 계정 없이 요청을 접수한다. */
export const USER_ROLES = ['AGENT', 'LEAD', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const TICKET_KINDS = ['REQUEST', 'INTERNAL'] as const;
export type TicketKind = (typeof TICKET_KINDS)[number];

export const TICKET_STATUSES = [
  'NEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'ON_HOLD',
  'RESOLVED',
  'CLOSED',
  'CANCELED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_EVENT_TYPES = [
  'CREATED',
  'STATUS',
  'ASSIGNEE',
  'PRIORITY',
  'CATEGORY',
  'ASSET_LINK',
  'ASSET_UNLINK',
  'REOPEN',
  'ATTACHMENT',
  /** 요청자를 직원 대장과 연결 */
  'REQUESTER',
  /** 본인 확인 기록 */
  'IDENTITY',
  /** 확인코드 재발급 */
  'ACCESS_CODE',
] as const;

/** 요청이 들어온 경로. 자체 업무에는 없다. */
export const TICKET_CHANNELS = ['PORTAL', 'PHONE', 'IN_PERSON'] as const;
export type TicketChannel = (typeof TICKET_CHANNELS)[number];

/** 계정·권한 업무를 처리하기 전의 본인 확인 방법 */
export const IDENTITY_METHODS = ['CALLBACK', 'IN_PERSON', 'MANAGER'] as const;
export type IdentityMethod = (typeof IDENTITY_METHODS)[number];

export const ASSET_TYPES = [
  'DESKTOP',
  'LAPTOP',
  'MONITOR',
  'PRINTER',
  'SERVER',
  'SWITCH',
  'ROUTER',
  'AP',
  'FIREWALL',
  'NAC',
  'OTHER',
] as const;
export type AssetType = (typeof ASSET_TYPES)[number];

export const ASSET_STATUSES = ['IN_USE', 'SPARE', 'REPAIR', 'RETIRED', 'LOST'] as const;
export type AssetStatus = (typeof ASSET_STATUSES)[number];

export const IP_STATUSES = ['ASSIGNED', 'RESERVED', 'DHCP_POOL', 'DEPRECATED'] as const;
export type IpStatus = (typeof IP_STATUSES)[number];
export const IP_ACTIONS = ['ASSIGN', 'RELEASE', 'CHANGE', 'RESERVE'] as const;

export const LOCALES = ['ko', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export const THEMES = ['system', 'light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
/** SAMPLE이면 화면에 "예시 데이터" 배지를 표시한다. */
export const DATA_MODES = ['SAMPLE', 'LIVE'] as const;

/** 요청자가 답하지 않을 때 자동으로 종결하기까지의 시간. 1시간~30일 */
export const DEFAULT_AUTO_CLOSE_HOURS = 7 * 24;
export const MAX_AUTO_CLOSE_HOURS = 30 * 24;

/** 동료에게 묻기에서 생기는 알림 */
export const FEEDBACK_NOTIFICATIONS = ['FEEDBACK_ASKED', 'FEEDBACK_ANSWERED'] as const;

/** 자리 배치도 한 구역의 칸 수 */
export const SEAT_COLUMNS = 12;
export const SEAT_ROWS = 10;

export const REPORT_FORMATS = ['xlsx', 'csv', 'pdf'] as const;

/** 감사 로그에 남기는 행위와 대상. 문구는 labels의 auditAction·auditEntity. */
export const AUDIT_ACTIONS = [
  'LOGIN',
  'LOGIN_FAIL',
  'LOGOUT',
  'ACCOUNT_LOCK',
  'PASSWORD_CHANGE',
  'PASSWORD_CHANGE_FAIL',
  'PASSWORD_RESET',
  'USER_CREATE',
  'USER_UPDATE',
  'IDENTITY_VERIFY',
  'ACCESS_CODE_REISSUE',
  'WORK_LOG_DELETE',
  'COMMENT_DELETE',
  'ATTACHMENT_DELETE',
  'FEEDBACK_WITHDRAW',
  'SETTINGS_UPDATE',
  'SEAT_CREATE',
  'SEAT_UPDATE',
  'SEAT_DELETE',
  'SEAT_FILL',
  'ASSET_CREATE',
  'ASSET_UPDATE',
  'ASSET_ASSIGN',
  'ASSET_RETURN',
  'ASSET_STATUS',
  'ASSET_IMPORT',
  'ASSET_EXPORT',
  'EMPLOYEE_CREATE',
  'EMPLOYEE_UPDATE',
  'EMPLOYEE_IMPORT',
  'EMPLOYEE_EXPORT',
  'DEPARTMENT_CREATE',
  'DEPARTMENT_UPDATE',
  'LOCATION_CREATE',
  'VLAN_CREATE',
  'VLAN_UPDATE',
  'VLAN_DELETE',
  'SUBNET_CREATE',
  'SUBNET_UPDATE',
  'SUBNET_DELETE',
  'IP_ASSIGN',
  'IP_RESERVE',
  'IP_CHANGE',
  'IP_RELEASE',
  'IP_DUPLICATE_BLOCKED',
  'IP_EXPORT',
  'REPORT_EXPORT',
  'AI_CHECK_LINK',
  'AI_DEVICE_CREATE',
  'AI_DEVICE_REVOKE',
  'AI_SKILL_DECIDE',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export const AUDIT_ENTITIES = [
  'user',
  'ticket',
  'asset',
  'employee',
  'department',
  'location',
  'vlan',
  'subnet',
  'ip',
  'report',
  'seat',
  'settings',
  'aiCheck',
  'aiDevice',
  'aiSkill',
] as const;
export type AuditEntity = (typeof AUDIT_ENTITIES)[number];
