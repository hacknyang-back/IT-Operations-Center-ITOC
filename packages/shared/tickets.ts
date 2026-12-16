import { z } from 'zod';
import { day, flag, id, line, optionalLine, paging, person, timestamp, version } from './common.ts';
import {
  ASSET_STATUSES,
  ASSET_TYPES,
  IP_STATUSES,
  TICKET_EVENT_TYPES,
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketStatus,
} from './enums.ts';

/** 미완료(현재). 목록 필터와 지표가 함께 쓴다. */
export const OPEN_STATUSES = ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'] as const;
export const isOpen = (status: TicketStatus) =>
  (OPEN_STATUSES as readonly TicketStatus[]).includes(status);

/** 화면 주소의 검색 조건과 API 쿼리가 같다. 대시보드의 숫자는 이 조건으로 근거 목록을 연다. */
export const ticketFilter = z.object({
  q: z.string().trim().max(100).optional(),
  kind: z.enum(TICKET_KINDS).optional(),
  status: z.enum(['OPEN', ...TICKET_STATUSES]).optional(),
  priority: z.enum(TICKET_PRIORITIES).optional(),
  categoryId: id.optional(),
  departmentId: id.optional(),
  assignee: z.union([z.enum(['me', 'none']), id]).optional(),
  requester: z.union([z.literal('me'), id]).optional(),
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

export const category = z.object({
  id: z.int(),
  kind: z.enum(TICKET_KINDS),
  code: z.string(),
  name: z.string(),
  defaultPriority: z.enum(TICKET_PRIORITIES),
  keywords: z.array(z.string()),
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

export const createTicketRequest = z.object({
  title: line(),
  description: line(10_000),
  categoryId: id,
  isSensitive: z.boolean().default(false),
  contactPhone: optionalLine(50),
  locationText: optionalLine(),
  assetIds: z.array(id).max(10).default([]),
  /** 전화 등으로 받은 요청을 IT팀이 대신 등록할 때만 */
  requesterId: id.optional(),
});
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

export const commentRequest = z.object({
  body: line(10_000),
  isInternal: z.boolean().default(false),
});
export const workLogRequest = z.object({
  startedAt: timestamp,
  endedAt: timestamp,
  activity: line(2000),
});

export const createdTicket = z.object({ id: z.int(), ticketNo: z.string() });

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
});
export type TicketListItem = z.infer<typeof ticketListItem>;

/** IP와 과거 이력은 IT팀에게만 보낸다. */
export const ticketAsset = z.object({
  id: z.int(),
  assetTag: z.string(),
  type: z.enum(ASSET_TYPES),
  manufacturer: z.string(),
  model: z.string(),
  staff: z
    .object({
      status: z.enum(ASSET_STATUSES),
      hostname: z.string().nullable(),
      userName: z.string().nullable(),
      location: z.string().nullable(),
      ips: z.array(
        z.object({
          id: z.int(),
          address: z.string(),
          status: z.enum(IP_STATUSES),
          subnetId: z.int(),
          subnetCidr: z.string(),
          subnetName: z.string(),
          vlanNo: z.int().nullable(),
          vlanName: z.string().nullable(),
        }),
      ),
      history: z.array(
        z.object({
          id: z.int(),
          ticketNo: z.string(),
          title: z.string(),
          status: z.enum(TICKET_STATUSES),
          createdAt: timestamp,
        }),
      ),
    })
    .optional(),
});
export type TicketAsset = z.infer<typeof ticketAsset>;

export const attachment = z.object({
  id: z.int(),
  originalName: z.string(),
  sizeBytes: z.int(),
  uploaderName: z.string(),
  workLogId: z.int().nullable(),
  createdAt: timestamp,
});
export type Attachment = z.infer<typeof attachment>;

export const ticketDetail = ticketListItem.extend({
  version: z.int(),
  description: z.string(),
  categoryId: z.int(),
  requesterId: z.int().nullable(),
  createdByName: z.string(),
  contactPhone: z.string().nullable(),
  locationText: z.string().nullable(),
  scheduledFor: z.string().nullable(),
  firstResponseAt: timestamp.nullable(),
  closedAt: timestamp.nullable(),
  resolutionSummary: z.string().nullable(),
  comments: z.array(
    z.object({
      id: z.int(),
      authorName: z.string(),
      authorIsStaff: z.boolean(),
      body: z.string(),
      isInternal: z.boolean(),
      createdAt: timestamp,
    }),
  ),
  events: z.array(
    z.object({
      id: z.int(),
      /** null = 시스템 */
      actorName: z.string().nullable(),
      type: z.enum(TICKET_EVENT_TYPES),
      fromValue: z.string().nullable(),
      toValue: z.string().nullable(),
      reason: z.string().nullable(),
      createdAt: timestamp,
    }),
  ),
  attachments: z.array(attachment),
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

export const agent = person.extend({ openCount: z.int() });
export type Agent = z.infer<typeof agent>;

export const myAsset = z.object({
  id: z.int(),
  assetTag: z.string(),
  type: z.enum(ASSET_TYPES),
  manufacturer: z.string(),
  model: z.string(),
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

export const MAX_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const MAX_ATTACHMENTS = 10;
/** 확장자별 저장 MIME. 서버는 내용의 첫 바이트도 확인한다. */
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
