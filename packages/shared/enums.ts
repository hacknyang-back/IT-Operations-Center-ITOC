// DB enum, API 검증, 화면 표시가 모두 이 목록을 쓴다.
export const USER_ROLES = ['EMPLOYEE', 'AGENT', 'LEAD', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];
export const USER_ROLE_LABELS: Record<UserRole, string> = {
  EMPLOYEE: '직원',
  AGENT: 'IT 담당자',
  LEAD: 'IT 팀장',
  ADMIN: 'IT 관리자',
};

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
] as const;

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
export const IP_ACTIONS = ['ASSIGN', 'RELEASE', 'CHANGE', 'RESERVE'] as const;

export const LOCALES = ['ko', 'en'] as const;
export const THEMES = ['system', 'light', 'dark'] as const;
/** SAMPLE이면 화면에 "예시 데이터" 배지를 표시한다. */
export const DATA_MODES = ['SAMPLE', 'LIVE'] as const;

export const REPORT_FORMATS = ['xlsx', 'csv', 'pdf'] as const;
