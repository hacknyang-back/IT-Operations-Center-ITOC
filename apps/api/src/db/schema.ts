// docs/DESIGN.md 6장 기준. EXCLUDE·트리거·trgm 인덱스·권한 회수·기준 데이터는 db/migrations의 커스텀 SQL에 있다.
import {
  AI_PLATFORMS,
  type AiReason,
  AI_VERDICTS,
  ASSET_STATUSES,
  ASSET_TYPES,
  BLOCK_REASONS,
  BLOCK_TOOLS,
  CHECK_LINKS,
  type CheckedItem,
  type CheckedSkill,
  DATA_MODES,
  DEFAULT_AUTO_CLOSE_HOURS,
  FEEDBACK_NOTIFICATIONS,
  IDENTITY_METHODS,
  IP_ACTIONS,
  IP_STATUSES,
  LOCALES,
  MAX_AUTO_CLOSE_HOURS,
  REPORT_FORMATS,
  SEAT_COLUMNS,
  SEAT_ROWS,
  SKILL_STATUSES,
  THEMES,
  TICKET_CHANNELS,
  TICKET_EVENT_TYPES,
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  USER_ROLES,
  type WindowsFacts,
} from '@itoc/shared';
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  boolean,
  check,
  cidr,
  customType,
  date,
  index,
  inet,
  integer,
  jsonb,
  macaddr,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const citext = customType<{ data: string }>({ dataType: () => 'citext' });
const tstz = () => timestamp({ withTimezone: true });
const createdAt = () => tstz().notNull().defaultNow();
/** 수정 가능한 테이블 공통. version은 낙관적 잠금(불일치 시 409)에 쓴다. */
const mutable = () => ({
  version: integer().notNull().default(1),
  createdAt: createdAt(),
  updatedAt: tstz()
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

export const userRole = pgEnum('user_role', USER_ROLES);
export const ticketKind = pgEnum('ticket_kind', TICKET_KINDS);
export const ticketStatus = pgEnum('ticket_status', TICKET_STATUSES);
export const ticketPriority = pgEnum('ticket_priority', TICKET_PRIORITIES);
export const assetType = pgEnum('asset_type', ASSET_TYPES);
export const assetStatus = pgEnum('asset_status', ASSET_STATUSES);
export const ipStatus = pgEnum('ip_status', IP_STATUSES);

// ── 조직·사용자·세션 ─────────────────────────────────────────────

export const departments = pgTable('departments', {
  id: serial().primaryKey(),
  code: text().notNull().unique(),
  name: text().notNull(),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const locations = pgTable(
  'locations',
  {
    id: serial().primaryKey(),
    building: text().notNull(),
    floor: text(),
    room: text(),
    createdAt: createdAt(),
  },
  (t) => [unique('locations_place_unique').on(t.building, t.floor, t.room).nullsNotDistinct()],
);

/** 직원 대장. 로그인 계정이 아니라 요청·장비·IP를 사람과 연결하는 업무 정보다. */
export const employees = pgTable(
  'employees',
  {
    id: serial().primaryKey(),
    employeeNo: citext().notNull().unique('employees_employee_no_unique'),
    name: text().notNull(),
    phone: text(),
    departmentId: integer().references(() => departments.id),
    locationId: integer().references(() => locations.id),
    isActive: boolean().notNull().default(true),
    ...mutable(),
  },
  (t) => [index().on(t.departmentId)],
);

/** IT팀(담당자·팀장·관리자)의 로그인 계정 */
export const users = pgTable(
  'users',
  {
    id: serial().primaryKey(),
    loginId: citext().notNull().unique('users_login_id_unique'),
    name: text().notNull(),
    role: userRole().notNull(),
    employeeId: integer()
      .unique('users_employee_unique')
      .references(() => employees.id),
    passwordHash: text().notNull(),
    mustChangePassword: boolean().notNull().default(true),
    temporaryPasswordExpiresAt: tstz(), // 관리자가 준 임시 비밀번호의 기한. 본인이 바꾸면 비운다.
    isActive: boolean().notNull().default(true),
    failedLoginCount: integer().notNull().default(0),
    lockedUntil: tstz(),
    lastLoginAt: tstz(),
    locale: text({ enum: LOCALES }).notNull().default('ko'),
    theme: text({ enum: THEMES }).notNull().default('system'),
    ...mutable(),
  },
  (t) => [
    check('users_locale', sql`${t.locale} IN ('ko','en')`),
    check('users_theme', sql`${t.theme} IN ('system','light','dark')`),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text().primaryKey(), // sha256(token)
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    expiresAt: tstz().notNull(),
    ipAddress: inet(),
    userAgent: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.userId)],
);

/** 로그인하지 않은 요청자의 브라우저. 확인코드를 맞히거나 직접 접수한 요청만 볼 수 있다. */
export const requesterSessions = pgTable(
  'requester_sessions',
  {
    id: text().primaryKey(), // sha256(token)
    /** true = "이 PC에서 기억하기" */
    remember: boolean().notNull(),
    expiresAt: tstz().notNull(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.expiresAt)],
);

// ── 요청·자체 업무 ───────────────────────────────────────────────

export const categories = pgTable('categories', {
  id: serial().primaryKey(),
  kind: ticketKind().notNull(),
  code: text().notNull().unique(),
  name: text().notNull(),
  defaultPriority: ticketPriority().notNull().default('P3'),
  /** 계정 초기화·권한 변경처럼 본인 확인을 기록해야 처리할 수 있는 분류 */
  requiresIdentityCheck: boolean().notNull().default(false),
  keywords: text().array().notNull().default([]),
  sortOrder: integer().notNull().default(0),
  isActive: boolean().notNull().default(true),
  createdAt: createdAt(),
});

export const slaTargets = pgTable(
  'sla_targets',
  {
    priority: ticketPriority().primaryKey(),
    targetMinutes: integer().notNull(),
  },
  (t) => [check('sla_targets_positive', sql`${t.targetMinutes} > 0`)],
);

export const ticketCounters = pgTable(
  'ticket_counters',
  {
    year: integer().notNull(),
    kind: ticketKind().notNull(),
    lastNo: integer().notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.year, t.kind] })],
);

export const tickets = pgTable(
  'tickets',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketNo: text().notNull().unique('tickets_ticket_no_unique'),
    kind: ticketKind().notNull(),
    title: text().notNull(),
    description: text().notNull(),
    categoryId: integer()
      .notNull()
      .references(() => categories.id),
    priority: ticketPriority().notNull(),
    status: ticketStatus().notNull().default('NEW'),
    /** 직원 대장과 연결되지 않았으면 NULL. 이름은 requesterName에 항상 있다. */
    requesterId: integer().references(() => employees.id),
    /** 접수 시점 이름. 직원 대장에서 찾지 못한 요청도 이 이름으로 접수된다. */
    requesterName: text(),
    /** 접수 시점 부서. 이후 부서 이동이 과거 보고서를 바꾸지 않게 한다. */
    requesterDepartmentId: integer().references(() => departments.id),
    /** 직원이 적은 부서가 대장에 없을 때만 적은 그대로 남긴다. */
    requesterDepartmentName: text(),
    /** 대신 등록한 IT 담당자. NULL = 직원이 직접 접수 */
    createdBy: integer().references(() => users.id),
    channel: text({ enum: TICKET_CHANNELS }),
    /** 접수한 PC의 주소. 참고 정보이며 본인 인증이 아니다. */
    clientIp: inet(),
    /** 같은 접수 화면에서 두 번 보내도 한 건만 만든다. */
    submissionId: uuid().unique('tickets_submission_unique'),
    accessCodeHash: text(),
    identityMethod: text({ enum: IDENTITY_METHODS }),
    identityVerifiedBy: integer().references(() => users.id),
    identityVerifiedAt: tstz(),
    assigneeId: integer().references(() => users.id),
    isSensitive: boolean().notNull().default(false),
    contactPhone: text(),
    locationText: text(),
    dueAt: tstz(),
    scheduledFor: date(),
    firstResponseAt: tstz(),
    resolvedAt: tstz(),
    closedAt: tstz(),
    /** 요청자가 답하지 않으면 종결할 시각. 해결로 바뀌는 순간의 설정으로 DB 트리거가 정하고, 다시 열면 비운다. */
    autoCloseAt: tstz(),
    resolutionSummary: text(),
    reopenCount: integer().notNull().default(0),
    aiSuggestion: jsonb(),
    ...mutable(),
  },
  (t) => [
    check(
      'tickets_requester_by_kind',
      sql`(${t.kind} = 'REQUEST') = (${t.requesterName} IS NOT NULL) AND (${t.kind} = 'REQUEST' OR ${t.requesterId} IS NULL)`,
    ),
    check(
      'tickets_channel_by_kind',
      sql`(${t.kind} = 'REQUEST') = (${t.channel} IS NOT NULL) AND (${t.createdBy} IS NOT NULL OR ${t.channel} = 'PORTAL')`,
    ),
    check('tickets_channel', sql`${t.channel} IN ('PORTAL','PHONE','IN_PERSON')`),
    check(
      'tickets_identity_complete',
      sql`num_nonnulls(${t.identityMethod}, ${t.identityVerifiedBy}, ${t.identityVerifiedAt}) IN (0, 3)`,
    ),
    check(
      'tickets_resolution_required',
      sql`${t.status} NOT IN ('RESOLVED','CLOSED') OR ${t.resolutionSummary} IS NOT NULL`,
    ),
    index().on(t.status, t.assigneeId),
    index().on(t.requesterId, t.createdAt),
    index().on(t.createdAt),
    index().on(t.resolvedAt),
    index('tickets_number_trgm').using('gin', t.ticketNo.op('gin_trgm_ops')),
  ],
);

const ticketRef = () =>
  bigint({ mode: 'number' })
    .notNull()
    .references(() => tickets.id, { onDelete: 'cascade' });

export const requesterSessionTickets = pgTable(
  'requester_session_tickets',
  {
    sessionId: text()
      .notNull()
      .references(() => requesterSessions.id, { onDelete: 'cascade' }),
    ticketId: ticketRef(),
    /** 이 브라우저가 마지막으로 본 시각. 이후의 IT팀 답변을 '새 소식'으로 표시한다. */
    seenAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.ticketId] }), index().on(t.ticketId)],
);

export const ticketComments = pgTable(
  'ticket_comments',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketId: ticketRef(),
    authorId: integer().references(() => users.id), // NULL = 요청자
    body: text().notNull(),
    isInternal: boolean().notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.ticketId, t.createdAt)],
);

/** IT팀 사람이 요청마다 어디까지 읽었는지. 안 읽은 메시지 수를 센다. */
export const ticketReads = pgTable(
  'ticket_reads',
  {
    userId: integer()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    ticketId: ticketRef(),
    /** 화면에서 본 마지막 메시지나 사진의 시각 */
    readAt: tstz().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.ticketId] }), index().on(t.ticketId)],
);

/**
 * 담당자가 동료에게 묻고 답을 받은 기록. 직원에게 보이는 ticket_comments와 표를 나눠,
 * 조건 하나를 빠뜨려도 직원 화면에 섞일 수 없게 한다.
 */
export const ticketFeedback = pgTable(
  'ticket_feedback',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketId: ticketRef(),
    askedBy: integer()
      .notNull()
      .references(() => users.id),
    askedTo: integer()
      .notNull()
      .references(() => users.id),
    question: text().notNull(),
    answer: text(),
    answeredAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    check('ticket_feedback_answer', sql`(${t.answer} IS NULL) = (${t.answeredAt} IS NULL)`),
    check('ticket_feedback_other', sql`${t.askedBy} <> ${t.askedTo}`),
    index().on(t.ticketId),
    index().on(t.askedTo, t.answeredAt),
    index().on(t.askedBy),
  ],
);

export const ticketEvents = pgTable(
  'ticket_events',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketId: ticketRef(),
    actorId: integer().references(() => users.id), // NULL = 요청자 또는 시스템
    byRequester: boolean().notNull().default(false),
    type: text({ enum: TICKET_EVENT_TYPES }).notNull(),
    fromValue: text(),
    toValue: text(),
    reason: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.ticketId, t.createdAt)],
);

export const workLogs = pgTable(
  'work_logs',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketId: ticketRef(),
    agentId: integer()
      .notNull()
      .references(() => users.id),
    startedAt: tstz().notNull(),
    endedAt: tstz().notNull(),
    minutes: integer().generatedAlwaysAs(
      sql`(extract(epoch FROM ended_at - started_at) / 60)::int`,
    ),
    activity: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'work_logs_period',
      sql`${t.endedAt} > ${t.startedAt} AND ${t.endedAt} - ${t.startedAt} <= interval '24 hours'`,
    ),
    index().on(t.agentId, t.startedAt),
    index().on(t.ticketId),
  ],
);

export const attachments = pgTable(
  'attachments',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ticketId: ticketRef(),
    commentId: bigint({ mode: 'number' }).references(() => ticketComments.id),
    workLogId: bigint({ mode: 'number' }).references(() => workLogs.id),
    uploaderId: integer().references(() => users.id), // NULL = 요청자
    originalName: text().notNull(),
    storageKey: text().notNull().unique('attachments_storage_key_unique'),
    mimeType: text().notNull(),
    sizeBytes: bigint({ mode: 'number' }).notNull(),
    sha256: text().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    check('attachments_max_size', sql`${t.sizeBytes} <= 20*1024*1024`),
    index().on(t.ticketId),
  ],
);

// ── 자산 대장 ────────────────────────────────────────────────────

export const assets = pgTable(
  'assets',
  {
    id: serial().primaryKey(),
    assetTag: text().notNull().unique('assets_asset_tag_unique'),
    type: assetType().notNull(),
    manufacturer: text().notNull(),
    model: text().notNull(),
    serialNo: text(),
    hostname: text(),
    status: assetStatus().notNull().default('SPARE'),
    currentEmployeeId: integer().references(() => employees.id), // 열린 지급 이력의 캐시
    departmentId: integer().references(() => departments.id),
    locationId: integer().references(() => locations.id),
    acquiredOn: date(),
    warrantyUntil: date(),
    retiredOn: date(),
    specs: jsonb().$type<Record<string, string>>().notNull().default({}),
    notes: text(),
    ...mutable(),
  },
  (t) => [
    unique('assets_serial_unique').on(t.manufacturer, t.serialNo),
    index().on(t.currentEmployeeId),
  ],
);

/**
 * 자리 배치도의 한 칸. 직원과 공용 장비만 잇고, 직원이 쓰는 장비와 IP는 대장에서 찾는다.
 * 같은 사실을 두 곳에 적지 않아야 장비를 옮겨도 배치도가 어긋나지 않는다.
 */
export const seats = pgTable(
  'seats',
  {
    id: serial().primaryKey(),
    locationId: integer()
      .notNull()
      .references(() => locations.id),
    label: text().notNull(),
    x: integer().notNull(),
    y: integer().notNull(),
    employeeId: integer()
      .unique('seats_employee_unique')
      .references(() => employees.id),
    /** 프린터처럼 사람이 아니라 자리에 놓인 장비 */
    assetId: integer()
      .unique('seats_asset_unique')
      .references(() => assets.id),
    ...mutable(),
  },
  (t) => [
    unique('seats_label_unique').on(t.locationId, t.label),
    unique('seats_cell_unique').on(t.locationId, t.x, t.y),
    check(
      'seats_in_grid',
      sql`${t.x} BETWEEN 0 AND ${sql.raw(String(SEAT_COLUMNS - 1))} AND ${t.y} BETWEEN 0 AND ${sql.raw(String(SEAT_ROWS - 1))}`,
    ),
  ],
);

export const networkDeviceDetails = pgTable('network_device_details', {
  assetId: integer()
    .primaryKey()
    .references(() => assets.id, { onDelete: 'cascade' }),
  role: text().notNull(),
  firmware: text(),
  rackPosition: text(),
  managerId: integer().references(() => users.id),
});

export const assetAssignments = pgTable(
  'asset_assignments',
  {
    id: serial().primaryKey(),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    employeeId: integer().references(() => employees.id),
    departmentId: integer().references(() => departments.id),
    locationId: integer().references(() => locations.id),
    assignedAt: tstz().notNull(),
    returnedAt: tstz(),
    assignedBy: integer()
      .notNull()
      .references(() => users.id),
    returnedBy: integer().references(() => users.id),
    note: text(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'asset_assignments_period',
      sql`${t.returnedAt} IS NULL OR ${t.returnedAt} >= ${t.assignedAt}`,
    ),
    uniqueIndex('one_open_assignment_per_asset')
      .on(t.assetId)
      .where(sql`${t.returnedAt} IS NULL`),
    index().on(t.employeeId),
  ],
);

export const ticketAssets = pgTable(
  'ticket_assets',
  {
    ticketId: ticketRef(),
    assetId: integer()
      .notNull()
      .references(() => assets.id),
    linkedBy: integer().references(() => users.id), // NULL = 요청자
    linkedAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.ticketId, t.assetId] }), index().on(t.assetId)],
);

// ── 네트워크·IP 대장 ─────────────────────────────────────────────

export const vlans = pgTable(
  'vlans',
  {
    id: serial().primaryKey(),
    vlanNo: integer().notNull().unique('vlans_vlan_no_unique'),
    name: text().notNull(),
    description: text(),
    ...mutable(),
  },
  (t) => [check('vlans_no_range', sql`${t.vlanNo} BETWEEN 1 AND 4094`)],
);

export const subnets = pgTable(
  'subnets',
  {
    id: serial().primaryKey(),
    cidr: cidr().notNull().unique(),
    name: text().notNull(),
    vlanId: integer().references(() => vlans.id),
    gateway: inet(),
    dnsServers: inet().array(),
    locationId: integer().references(() => locations.id),
    purpose: text(),
    ...mutable(),
  },
  (t) => [check('subnets_ipv4', sql`family(${t.cidr}) = 4`)],
);

export const ipAddresses = pgTable(
  'ip_addresses',
  {
    id: serial().primaryKey(),
    subnetId: integer()
      .notNull()
      .references(() => subnets.id),
    address: inet().notNull().unique(), // 중복 할당을 DB가 차단
    status: ipStatus().notNull().default('ASSIGNED'),
    hostname: text(),
    macAddress: macaddr(),
    assetId: integer().references(() => assets.id),
    ownerEmployeeId: integer().references(() => employees.id),
    purpose: text(),
    note: text(),
    ...mutable(),
  },
  (t) => [
    check('ip_addresses_ipv4_host', sql`family(${t.address}) = 4 AND masklen(${t.address}) = 32`),
    uniqueIndex('ip_mac_unique')
      .on(t.macAddress)
      .where(sql`${t.macAddress} IS NOT NULL AND ${t.status} = 'ASSIGNED'`),
    index().on(t.assetId),
    index().on(t.subnetId),
  ],
);

export const ipEvents = pgTable(
  'ip_events',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    ipAddressId: integer().references(() => ipAddresses.id, { onDelete: 'set null' }),
    address: inet().notNull(),
    action: text({ enum: IP_ACTIONS }).notNull(),
    before: jsonb(),
    after: jsonb(),
    actorId: integer()
      .notNull()
      .references(() => users.id),
    ticketId: bigint({ mode: 'number' }).references(() => tickets.id),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.address, t.createdAt)],
);

// ── 감사 로그·알림·보고서 ────────────────────────────────────────

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    // 외래 키와 enum을 쓰지 않는다. 계정이 지워지거나 역할 종류가 바뀌어도 기록은 그대로 남아야 한다.
    actorId: integer(),
    actorRole: text(),
    action: text().notNull(),
    entityType: text(),
    entityId: text(),
    before: jsonb(),
    after: jsonb(),
    ipAddress: inet(),
    userAgent: text(),
    requestId: text(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.entityType, t.entityId, t.createdAt), index().on(t.action, t.createdAt)],
);

export const notifications = pgTable(
  'notifications',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    userId: integer()
      .notNull()
      .references(() => users.id),
    ticketId: bigint({ mode: 'number' }).references(() => tickets.id),
    type: text().notNull(),
    /** 1.2.0에 생긴 알림의 종류. type에는 1.1이 아는 값을 적어 두어야 되돌렸을 때도 알림 화면이 열린다. */
    detail: text({ enum: FEEDBACK_NOTIFICATIONS }),
    message: text().notNull(),
    readAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.userId, t.createdAt),
    index('notifications_latest').on(t.userId, t.id.desc().nullsFirst()),
    index('notifications_unread')
      .on(t.userId, t.ticketId)
      .where(sql`${t.readAt} IS NULL`),
  ],
);

export const reportExports = pgTable(
  'report_exports',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    requestedBy: integer()
      .notNull()
      .references(() => users.id),
    params: jsonb().notNull(),
    format: text({ enum: REPORT_FORMATS }).notNull(),
    rowCount: integer(),
    checksum: text(),
    createdAt: createdAt(),
  },
  (t) => [check('report_exports_format', sql`${t.format} IN ('xlsx','csv','pdf')`)],
);

/** 항상 한 행뿐인 설정. 행은 마이그레이션이 만든다. 목표시간(SLA)은 sla_targets에 있다. */
export const appSettings = pgTable(
  'app_settings',
  {
    id: boolean().primaryKey().default(true),
    dataMode: text({ enum: DATA_MODES }).notNull().default('SAMPLE'),
    /** 1.1로 되돌렸을 때만 읽는다. autoCloseHours를 바꿀 때 날짜로 올려 함께 적는다. */
    autoCloseDays: integer().notNull().default(7),
    autoCloseHours: integer().notNull().default(DEFAULT_AUTO_CLOSE_HOURS),
    /** 사고가 났을 때 직원이 걸 IT팀 전화 */
    helpPhone: text(),
    updatedBy: integer().references(() => users.id),
    updatedAt: tstz()
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    check('app_settings_single_row', sql`${t.id}`),
    check('app_settings_data_mode', sql`${t.dataMode} IN ('SAMPLE','LIVE')`),
    check('app_settings_auto_close_days', sql`${t.autoCloseDays} > 0`),
    check(
      'app_settings_auto_close_hours',
      sql`${t.autoCloseHours} BETWEEN 1 AND ${sql.raw(String(MAX_AUTO_CLOSE_HOURS))}`,
    ),
  ],
);

export const maintenancePlans = pgTable('maintenance_plans', {
  id: serial().primaryKey(),
  title: text().notNull(),
  categoryId: integer().references(() => categories.id),
  rrule: text().notNull(),
  defaultAssigneeId: integer().references(() => users.id),
  nextRunOn: date().notNull(),
  isActive: boolean().notNull().default(true),
  ...mutable(),
});

// ── AI 보안 ──────────────────────────────────────────────────────

/** 점검 프로그램을 받을 때 주는 1회용 코드. 원본은 주지 않고 해시만 남긴다. */
export const aiCheckCodes = pgTable(
  'ai_check_codes',
  {
    id: text().primaryKey(), // sha256(코드)
    platform: text({ enum: AI_PLATFORMS }).notNull(),
    clientIp: inet().notNull(),
    expiresAt: tstz().notNull(),
    usedAt: tstz(),
    createdAt: createdAt(),
  },
  (t) => [index().on(t.createdAt), index().on(t.clientIp, t.createdAt)],
);

/** PC가 보낸 점검 결과. 본인 확인을 거치지 않은 값이며 판정은 서버가 다시 매긴 것이다. */
export const aiChecks = pgTable(
  'ai_checks',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    codeHash: text().notNull().unique('ai_checks_code_unique'),
    /** 받은 내용의 해시. 응답을 못 받아 똑같이 다시 보낸 것인지 가린다. */
    digest: text().notNull(),
    platform: text({ enum: AI_PLATFORMS }).notNull(),
    programVersion: text().notNull(),
    pcName: text().notNull(),
    clientIp: inet(),
    verdict: text({ enum: AI_VERDICTS }).notNull(),
    items: jsonb().$type<CheckedItem[]>().notNull(),
    skills: jsonb().$type<CheckedSkill[]>().notNull(),
    windows: jsonb().$type<WindowsFacts>(),
    /** 어느 장비인지 확인했을 때만. 적어 보낸 PC 이름만으로는 잇지 않는다. */
    assetId: integer().references(() => assets.id),
    linkedBy: text({ enum: CHECK_LINKS }),
    /** 같은 PC의 같은 위험인지. 열린 요청이 있으면 새로 만들지 않는다. */
    dangerKey: text(),
    ticketId: bigint({ mode: 'number' }).references(() => tickets.id),
    createdAt: createdAt(),
  },
  (t) => [
    check('ai_checks_link', sql`(${t.assetId} IS NULL) = (${t.linkedBy} IS NULL)`),
    index().on(t.assetId, t.createdAt),
    index().on(t.createdAt),
    index().on(t.dangerKey),
  ],
);

/** 문지기를 설치한 개발자 PC. 토큰 원본은 등록할 때 한 번만 보여 주고 해시만 남긴다. */
export const aiDevices = pgTable('ai_devices', {
  id: serial().primaryKey(),
  name: text().notNull().unique('ai_devices_name_unique'),
  platform: text({ enum: AI_PLATFORMS }).notNull(),
  assetId: integer().references(() => assets.id),
  tokenHash: text().notNull().unique('ai_devices_token_unique'),
  guardVersion: text(),
  /** 문지기가 마지막으로 연락한 시각. 지금 켜져 있다는 뜻은 아니다. */
  lastSeenAt: tstz(),
  revokedAt: tstz(),
  createdBy: integer()
    .notNull()
    .references(() => users.id),
  createdAt: createdAt(),
});

/** 스킬 승인. 이름이 아니라 파일 묶음의 해시로 승인하므로 한 글자만 바뀌어도 다른 스킬이다. */
export const aiSkills = pgTable(
  'ai_skills',
  {
    id: serial().primaryKey(),
    name: text().notNull(),
    hash: text().notNull().unique('ai_skills_hash_unique'),
    status: text({ enum: SKILL_STATUSES }).notNull().default('PENDING'),
    fileCount: integer().notNull(),
    reasons: jsonb().$type<AiReason[]>().notNull(),
    note: text(),
    requestedBy: integer().references(() => aiDevices.id),
    decidedBy: integer().references(() => users.id),
    decidedAt: tstz(),
    decisionNote: text(),
    ...mutable(),
  },
  (t) => [
    check('ai_skills_decided', sql`${t.status} = 'PENDING' OR ${t.decidedBy} IS NOT NULL`),
    index().on(t.status),
  ],
);

/** 문지기가 실제로 막은 기록. 명령 내용은 받지 않는다. */
export const aiBlocks = pgTable(
  'ai_blocks',
  {
    id: bigserial({ mode: 'number' }).primaryKey(),
    deviceId: integer()
      .notNull()
      .references(() => aiDevices.id),
    uid: uuid().notNull(),
    reason: text({ enum: BLOCK_REASONS }).notNull(),
    tool: text({ enum: BLOCK_TOOLS }).notNull(),
    skillName: text(),
    skillHash: text(),
    /** PC의 시계 */
    occurredAt: tstz().notNull(),
    receivedAt: tstz().notNull().defaultNow(),
  },
  (t) => [
    unique('ai_blocks_uid_unique').on(t.deviceId, t.uid),
    index().on(t.receivedAt),
    index().on(t.deviceId, t.receivedAt),
  ],
);
