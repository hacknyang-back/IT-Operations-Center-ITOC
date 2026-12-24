import { z } from 'zod';
import { day, flag, id, line, optionalLine, paging, timestamp, version } from './common.ts';
import {
  ASSET_STATUSES,
  ASSET_TYPES,
  FEEDBACK_NOTIFICATIONS,
  IDENTITY_METHODS,
  IP_STATUSES,
  TICKET_CHANNELS,
  TICKET_EVENT_TYPES,
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketStatus,
  USER_ROLES,
} from './enums.ts';

/** 미완료(현재). 목록 필터와 지표가 함께 쓴다. */
export const OPEN_STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] as const;
/** 담당자가 정해져 일하는 중이거나 잠시 멈춘 것 */
export const WORKING_STATUSES = ['ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] as const;
export const isOpen = (status: TicketStatus) =>
  (OPEN_STATUSES as readonly TicketStatus[]).includes(status);

/** 화면 주소의 검색 조건과 API 쿼리가 같다. 대시보드의 숫자는 이 조건으로 근거 목록을 연다. */
export const ticketFilter = z.object({
  q: z.coerce.string().trim().max(100).optional(),
  kind: z.enum(TICKET_KINDS).optional(),
  status: z.enum(['OPEN', 'WORKING', ...TICKET_STATUSES]).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  categoryId: id.optional(),
  /** none: 부서 정보가 없는 업무 */
  departmentId: z.union([z.literal('none'), id]).optional(),
  assignee: z.union([z.enum(['me', 'none']), id]).optional(),
  /** 직원 대장의 직원 */
  requester: id.optional(),
  /** 직원 대장과 연결되지 않은 요청 */
  unlinked: flag.optional(),
  assetId: id.optional(),
  overdue: flag.optional(),
  reopened: flag.optional(),
  createdFrom: day.optional(),
  createdTo: day.optional(),
  resolvedFrom: day.optional(),
  resolvedTo: day.optional(),
  workedFrom: day.optional(),
  workedTo: day.optional(),
  workedBy: id.optional(),
});
export type TicketFilter = z.infer<typeof ticketFilter>;

export const ticketListQuery = ticketFilter.extend({
  ...paging.shape,
  sort: z.enum(['newest', 'oldest', 'due', 'priority']).default('newest'),
});
export type TicketListQuery = z.infer<typeof ticketListQuery>;

/** 목록 위의 숫자 카드. 상태를 뺀 나머지 조건은 목록과 같다. */
export const ticketCounts = z.object({
  all: z.int(),
  NEW: z.int(),
  WORKING: z.int(),
  RESOLVED: z.int(),
  CLOSED: z.int(),
});
export type TicketCounts = z.infer<typeof ticketCounts>;

export const category = z.object({
  id: z.int(),
  kind: z.enum(TICKET_KINDS),
  code: z.string(),
  name: z.string(),
  defaultPriority: z.enum(TICKET_PRIORITIES),
  keywords: z.array(z.string()),
  requiresIdentityCheck: z.boolean(),
});
export type Category = z.infer<typeof category>;

/** 규칙 기반 분류 제안. 키워드가 가장 많이 들어 있는 분류를 고르고, 없으면 제안하지 않는다. */
export function suggestCategory(text: string, categories: readonly Category[]) {
  const haystack = text.toLowerCase();
  let best: Category | undefined;
  let bestHits = 0;
  for (const c of categories) {
    const hits = c.keywords.filter((k) => haystack.includes(k.toLowerCase())).length;
    if (hits > bestHits) [best, bestHits] = [c, hits];
  }
  return best;
}

/** 직원 접수와 IT팀의 대리 등록이 함께 쓰는 항목. 제목 한 줄이면 접수할 수 있다. */
export const requestFields = z.object({
  title: line(),
  description: z.string().trim().max(10_000).default(''),
  categoryId: id,
  isSensitive: z.boolean().default(false),
  contactPhone: optionalLine(50),
  locationText: optionalLine(),
  assetIds: z.array(id).max(10).default([]),
});
/** 전화·구두로 받은 요청을 IT팀이 대신 등록한다. 직원을 고르거나, 대장에 없으면 이름을 적는다. */
export const createTicketRequest = requestFields
  .extend({
    channel: z.enum(['PHONE', 'IN_PERSON']),
    employeeId: id.optional(),
    requesterName: line(50).optional(),
    departmentId: id.optional(),
  })
  .refine((v) => (v.employeeId === undefined) !== (v.requesterName === undefined));
export type CreateTicketRequest = z.input<typeof createTicketRequest>;

export const createInternalRequest = z.object({
  title: line(),
  description: line(10_000),
  categoryId: id,
  priority: z.enum(TICKET_PRIORITIES),
  scheduledFor: day.nullish(),
  assigneeId: id.nullish(),
  assetIds: z.array(id).max(50).default([]),
});
export type CreateInternalRequest = z.input<typeof createInternalRequest>;

export const updateTicketRequest = z
  .object({ priority: z.enum(TICKET_PRIORITIES), categoryId: id })
  .partial()
  .extend({ version });
export const assignRequest = z.object({ assigneeId: id, version });
/** 배정(ASSIGNED)은 assignRequest로만 한다. */
export const transitionRequest = z.object({
  to: z.enum(['IN_PROGRESS', 'ON_HOLD', 'RESOLVED', 'CLOSED', 'CANCELED']),
  reason: optionalLine(2000),
  resolution: optionalLine(10_000),
  version,
});
export type TransitionRequest = z.input<typeof transitionRequest>;

/** 한 건을 열 때 답글을 모두 읽으므로 수를 제한한다. */
export const MAX_COMMENTS = 500;
export const MAX_REQUESTER_COMMENTS = 100;
export const commentRequest = z.object({
  body: line(10_000),
  isInternal: z.boolean().default(false),
});
/** 화면에서 본 마지막 메시지의 시각까지만 읽은 것으로 한다. */
export const readRequest = z.object({ upTo: timestamp });
export const workLogRequest = z.object({
  startedAt: timestamp,
  endedAt: timestamp,
  activity: line(2000),
});

export const identityRequest = z.object({ method: z.enum(IDENTITY_METHODS), version });
export const linkRequesterRequest = z.object({ employeeId: id, version });
export const accessCodeRequest = z.object({ version });
export const accessCodeResponse = z.object({ accessCode: z.string() });

export const createdTicket = z.object({ id: z.int(), ticketNo: z.string() });
/** 확인코드 원본은 이때 한 번만 보낸다. 서버에는 해시만 있다. */
export const createdRequest = createdTicket.extend({ accessCode: z.string() });

export const ticketListItem = z.object({
  id: z.int(),
  ticketNo: z.string(),
  kind: z.enum(TICKET_KINDS),
  title: z.string(),
  status: z.enum(TICKET_STATUSES),
  priority: z.enum(TICKET_PRIORITIES),
  categoryCode: z.string(),
  categoryName: z.string(),
  requesterName: z.string().nullable(),
  departmentName: z.string().nullable(),
  assigneeId: z.int().nullable(),
  assigneeName: z.string().nullable(),
  isSensitive: z.boolean(),
  reopenCount: z.int(),
  dueAt: timestamp.nullable(),
  createdAt: timestamp,
  resolvedAt: timestamp.nullable(),
  /** 맡았거나 열어 본 요청에 새로 온 메시지와 사진. 내가 쓴 것은 세지 않는다. */
  unreadCount: z.int(),
});
export type TicketListItem = z.infer<typeof ticketListItem>;

/** 요청자에게도 보여 주는 장비 정보 */
export const basicAsset = z.object({
  id: z.int(),
  assetTag: z.string(),
  type: z.enum(ASSET_TYPES),
  manufacturer: z.string(),
  model: z.string(),
});

/** 장비에 연결된 IP → 서브넷 → VLAN */
export const assetIp = z.object({
  id: z.int(),
  address: z.string(),
  status: z.enum(IP_STATUSES),
  subnetId: z.int(),
  subnetCidr: z.string(),
  subnetName: z.string(),
  vlanNo: z.int().nullable(),
  vlanName: z.string().nullable(),
});

export const ticketAsset = basicAsset.extend({
  status: z.enum(ASSET_STATUSES),
  hostname: z.string().nullable(),
  userName: z.string().nullable(),
  location: z.string().nullable(),
  ips: z.array(assetIp),
  history: z.array(
    z.object({
      id: z.int(),
      ticketNo: z.string(),
      title: z.string(),
      status: z.enum(TICKET_STATUSES),
      createdAt: timestamp,
    }),
  ),
});
export type TicketAsset = z.infer<typeof ticketAsset>;

export const attachment = z.object({
  id: z.int(),
  originalName: z.string(),
  sizeBytes: z.int(),
  uploaderName: z.string(),
  mine: z.boolean(),
  byRequester: z.boolean(),
  workLogId: z.int().nullable(),
  createdAt: timestamp,
});
export type Attachment = z.infer<typeof attachment>;

/** 동료에게 묻고 받은 답. 직원 화면의 스키마에는 아예 없다. */
export const feedback = z.object({
  id: z.int(),
  askedBy: z.int(),
  askedByName: z.string(),
  askedTo: z.int(),
  askedToName: z.string(),
  question: z.string(),
  answer: z.string().nullable(),
  createdAt: timestamp,
  answeredAt: timestamp.nullable(),
});
export type Feedback = z.infer<typeof feedback>;
export const MAX_FEEDBACK = 50;
export const askFeedbackRequest = z.object({ askedTo: id, question: line(2000) });
export const answerFeedbackRequest = z.object({ answer: line(5000) });

export const feedbackFilter = ticketFilter
  .pick({ kind: true, categoryId: true, departmentId: true })
  .extend({
    /** todo: 내가 아직 답하지 않은 것, history: 주고받은 것 모두 */
    view: z.enum(['todo', 'history']).default('history'),
    answeredBy: id.optional(),
    answeredFrom: day.optional(),
    answeredTo: day.optional(),
  });
export type FeedbackFilter = z.infer<typeof feedbackFilter>;
export const feedbackQuery = feedbackFilter.extend(paging.shape);
export const feedbackListItem = feedback.extend({
  ticketId: z.int(),
  ticketNo: z.string(),
  ticketTitle: z.string(),
  ticketStatus: z.enum(TICKET_STATUSES),
});
export type FeedbackListItem = z.infer<typeof feedbackListItem>;

export const ticketDetail = ticketListItem.extend({
  version: z.int(),
  description: z.string(),
  categoryId: z.int(),
  requesterId: z.int().nullable(),
  requesterEmployeeNo: z.string().nullable(),
  /** 직원 대장의 번호. 본인 확인 전화는 요청에 적힌 번호가 아니라 이 번호로 한다. */
  requesterPhone: z.string().nullable(),
  /** 자리 배치도에서 요청자가 앉은 자리 */
  requesterSeatId: z.int().nullable(),
  /** null = 직원이 직접 접수 */
  createdByName: z.string().nullable(),
  channel: z.enum(TICKET_CHANNELS).nullable(),
  clientIp: z.string().nullable(),
  requiresIdentityCheck: z.boolean(),
  identityMethod: z.enum(IDENTITY_METHODS).nullable(),
  identityVerifiedAt: timestamp.nullable(),
  identityVerifiedByName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  locationText: z.string().nullable(),
  scheduledFor: z.string().nullable(),
  firstResponseAt: timestamp.nullable(),
  closedAt: timestamp.nullable(),
  /** 요청자가 답하지 않으면 자동으로 종결되는 시각 */
  autoCloseAt: timestamp.nullable(),
  resolutionSummary: z.string().nullable(),
  comments: z.array(
    z.object({
      id: z.int(),
      authorName: z.string(),
      mine: z.boolean(),
      byRequester: z.boolean(),
      body: z.string(),
      isInternal: z.boolean(),
      createdAt: timestamp,
    }),
  ),
  events: z.array(
    z.object({
      id: z.int(),
      actorName: z.string().nullable(),
      /** actorName이 없고 이 값도 false면 시스템 */
      byRequester: z.boolean(),
      type: z.enum(TICKET_EVENT_TYPES),
      fromValue: z.string().nullable(),
      toValue: z.string().nullable(),
      reason: z.string().nullable(),
      createdAt: timestamp,
    }),
  ),
  attachments: z.array(attachment),
  feedback: z.array(feedback),
  assets: z.array(ticketAsset),
  workLogs: z.array(
    z.object({
      id: z.int(),
      agentId: z.int(),
      agentName: z.string(),
      startedAt: timestamp,
      endedAt: timestamp,
      minutes: z.int(),
      activity: z.string(),
    }),
  ),
  /** 지금 이 사용자가 할 수 있는 상태 변경. 버튼은 이 목록으로만 만든다. */
  transitions: z.array(
    z.object({
      to: z.enum(TICKET_STATUSES),
      requires: z.enum(['assignee', 'reason', 'resolution']).nullable(),
    }),
  ),
});
export type TicketDetail = z.infer<typeof ticketDetail>;

export const similarTicket = z.object({
  id: z.int(),
  ticketNo: z.string(),
  title: z.string(),
  resolutionSummary: z.string().nullable(),
  resolvedAt: timestamp.nullable(),
});

export const agent = z.object({
  id: z.int(),
  name: z.string(),
  role: z.enum(USER_ROLES),
  /** 접수부터 보류까지 모두 */
  openCount: z.int(),
  inProgressCount: z.int(),
  onHoldCount: z.int(),
  doneTodayCount: z.int(),
});
export type Agent = z.infer<typeof agent>;

export const myAsset = basicAsset.extend({
  /** 본인에게 지급된 것이 아니라 같은 위치에서 함께 쓰는 프린터 */
  shared: z.boolean(),
});
export type MyAsset = z.infer<typeof myAsset>;

export const NOTIFICATION_TYPES = [
  'ASSIGNED',
  'COMMENT',
  'STATUS',
  'REOPENED',
  'CANCELED',
  ...FEEDBACK_NOTIFICATIONS,
] as const;
export const notificationList = z.object({
  unread: z.int(),
  items: z.array(
    z.object({
      id: z.int(),
      type: z.enum(NOTIFICATION_TYPES),
      /** 알림이 생긴 시점의 요청 제목 */
      message: z.string(),
      ticketId: z.int().nullable(),
      ticketNo: z.string().nullable(),
      readAt: timestamp.nullable(),
      createdAt: timestamp,
    }),
  ),
});

/** 화면에서 본 가장 최근 알림까지만 읽음으로 바꾼다. 그 사이 새로 온 알림은 안 읽음으로 남는다. */
export const readNotificationsRequest = z.union([
  z.strictObject({ upTo: id }),
  /** 하나를 눌러 열었을 때 그것만 */
  z.strictObject({ id }),
]);

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
/** 확장자별 저장 MIME. 서버는 내용의 첫 바이트도 확인한다. */
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;
/** 대화에서 바로 보여 줄 수 있는 사진. 서버가 확장자와 내용이 같은지 이미 확인했다. */
export const isPhoto = (name: string) => IMAGE.test(name);
export const ATTACHMENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  pdf: 'application/pdf',
  txt: 'text/plain',
  log: 'text/plain',
  csv: 'text/csv',
  zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  hwpx: 'application/haansofthwpx',
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
  hwp: 'application/x-hwp',
};
