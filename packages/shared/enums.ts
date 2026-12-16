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

export const REPORT_FORMATS = ['xlsx', 'csv', 'pdf'] as const;
