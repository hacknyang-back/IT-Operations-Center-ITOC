import { z } from 'zod';
import { id, line, timestamp } from './common.ts';
import { TICKET_STATUSES } from './enums.ts';
import { basicAsset, category, myAsset, requestFields } from './tickets.ts';

/**
 * 직원의 간편 접수. 로그인도 본인 인증도 아니다.
 * 사번과 접속 IP는 입력을 줄이는 편의 기능일 뿐이므로, 이름은 가려서 보내고 다른 요청은 알려주지 않는다.
 */

/** 이 브라우저에서 요청을 기억하는 기간 */
export const REMEMBER_DAYS = 90;
export const TEMPORARY_HOURS = 2;

/** 김직원 → 김*원. 사번을 넣어 보는 것만으로 이름을 알아낼 수 없게 한다. */
export function maskName(name: string): string {
  const chars = [...name.trim()];
  if (chars.length <= 1) return '*';
  if (chars.length === 2) return `${chars[0]}*`;
  return `${chars[0]}${'*'.repeat(chars.length - 2)}${chars.at(-1)}`;
}

export const employeeNo = line(30);

export const employeeHint = z.object({
  maskedName: z.string(),
  departmentName: z.string().nullable(),
  devices: z.array(myAsset),
});
export type EmployeeHint = z.infer<typeof employeeHint>;

export const intakeContext = z.object({
  /** 접수할 때 그대로 돌려보낸다. 같은 화면에서 두 번 보내도 한 건만 접수된다. */
  formToken: z.string(),
  categories: z.array(category),
  departments: z.array(z.object({ id: z.int(), name: z.string() })),
  /** 접속 IP가 IP 대장의 장비와 일치할 때의 추정 */
  device: basicAsset.nullable(),
  owner: employeeHint.nullable(),
});
export type IntakeContext = z.infer<typeof intakeContext>;

export const lookupEmployeeRequest = z.object({ employeeNo });

export const intakeRequest = requestFields.extend({
  formToken: z.string().max(200),
  requester: z.discriminatedUnion('by', [
    z.object({ by: z.literal('EMPLOYEE_NO'), employeeNo }),
    /** 접속 IP로 추정한 장비의 사용자 */
    z.object({ by: z.literal('DEVICE') }),
    z.object({ by: z.literal('NAME'), name: line(50), departmentId: id.optional() }),
  ]),
  /** REMEMBER_DAYS 동안 기억. 아니면 브라우저를 닫거나 TEMPORARY_HOURS가 지나면 잊는다. */
  remember: z.boolean(),
  confirmDuplicate: z.boolean().default(false),
});
export type IntakeRequest = z.input<typeof intakeRequest>;
export const intakeCreated = z.object({ ticketNo: z.string(), accessCode: z.string() });

export const ticketNo = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^REQ-\d{4}-\d{5,}$/);
export const accessRequest = z.object({
  ticketNo,
  accessCode: line(40),
  remember: z.boolean(),
});

export const myTicket = z.object({
  ticketNo: z.string(),
  title: z.string(),
  status: z.enum(TICKET_STATUSES),
  createdAt: timestamp,
  /** 이 브라우저에서 마지막으로 본 뒤 IT팀의 답변이나 상태 변경이 있었다 */
  hasUpdate: z.boolean(),
  remembered: z.boolean(),
});
export type MyTicket = z.infer<typeof myTicket>;

export const requesterTransition = z.object({
  to: z.enum(['IN_PROGRESS', 'CLOSED', 'CANCELED']),
  reason: z.string().trim().max(2000).optional(),
  version: z.int().positive(),
});

/** 요청자가 보는 상세. 내부 메모·작업 기록·IP·다른 요청은 아예 조회하지 않는다. */
export const requesterTicket = z.object({
  ticketNo: z.string(),
  title: z.string(),
  description: z.string(),
  status: z.enum(TICKET_STATUSES),
  categoryCode: z.string(),
  categoryName: z.string(),
  requesterName: z.string(),
  assigneeName: z.string().nullable(),
  requiresIdentityCheck: z.boolean(),
  dueAt: timestamp.nullable(),
  createdAt: timestamp,
  resolvedAt: timestamp.nullable(),
  resolutionSummary: z.string().nullable(),
  version: z.int(),
  remembered: z.boolean(),
  assets: z.array(basicAsset),
  comments: z.array(
    z.object({
      id: z.int(),
      /** null = 요청자 본인 */
      staffName: z.string().nullable(),
      body: z.string(),
      createdAt: timestamp,
    }),
  ),
  events: z.array(
    z.object({
      id: z.int(),
      toStatus: z.enum(TICKET_STATUSES),
      reopened: z.boolean(),
      by: z.enum(['REQUESTER', 'STAFF', 'SYSTEM']),
      reason: z.string().nullable(),
      createdAt: timestamp,
    }),
  ),
  attachments: z.array(
    z.object({
      id: z.int(),
      originalName: z.string(),
      sizeBytes: z.int(),
      byRequester: z.boolean(),
      createdAt: timestamp,
    }),
  ),
  transitions: z.array(
    z.object({
      to: z.enum(TICKET_STATUSES),
      requires: z.enum(['assignee', 'reason', 'resolution']).nullable(),
    }),
  ),
});
export type RequesterTicket = z.infer<typeof requesterTicket>;
