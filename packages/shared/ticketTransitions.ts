import type { TicketKind, TicketStatus } from './enums.ts';

/** REQUESTER = 확인코드로 접근한 요청자(로그인 계정 아님), STAFF = IT 담당자·팀장·관리자, SYSTEM = 자동 처리 */
export type TicketActor = 'REQUESTER' | 'STAFF' | 'SYSTEM';

export interface TicketTransition {
  from: TicketStatus;
  to: TicketStatus;
  actors: Record<TicketKind, readonly TicketActor[]>;
  /** 함께 입력해야 하는 값 */
  requires?: 'assignee' | 'reason' | 'resolution';
}

const STAFF_ONLY = { REQUEST: ['STAFF'], INTERNAL: ['STAFF'] } as const;
const CANCELABLE = { REQUEST: ['REQUESTER', 'STAFF'], INTERNAL: ['STAFF'] } as const;

/** 여기에 없는 전이는 서버가 409로 거부한다. */
export const TICKET_TRANSITIONS: readonly TicketTransition[] = [
  { from: 'NEW', to: 'ASSIGNED', actors: STAFF_ONLY, requires: 'assignee' },
  { from: 'NEW', to: 'CANCELED', actors: CANCELABLE },
  { from: 'ASSIGNED', to: 'CANCELED', actors: CANCELABLE },
  { from: 'ASSIGNED', to: 'IN_PROGRESS', actors: STAFF_ONLY },
  { from: 'IN_PROGRESS', to: 'ON_HOLD', actors: STAFF_ONLY, requires: 'reason' },
  { from: 'ON_HOLD', to: 'IN_PROGRESS', actors: STAFF_ONLY },
  { from: 'IN_PROGRESS', to: 'RESOLVED', actors: STAFF_ONLY, requires: 'resolution' },
  // 자체 업무는 요청자 확인 단계가 없다.
  {
    from: 'RESOLVED',
    to: 'CLOSED',
    actors: { REQUEST: ['REQUESTER', 'SYSTEM'], INTERNAL: ['STAFF'] },
  },
  {
    from: 'RESOLVED',
    to: 'IN_PROGRESS',
    // 전화로 재발생을 알린 직원을 위해 IT팀도 다시 열 수 있다. 확인(종결)은 요청자나 자동 종결만 한다.
    actors: { REQUEST: ['REQUESTER', 'STAFF'], INTERNAL: ['STAFF'] },
    requires: 'reason',
  },
];

export function findTransition(
  kind: TicketKind,
  from: TicketStatus,
  to: TicketStatus,
  actor: TicketActor,
): TicketTransition | undefined {
  return TICKET_TRANSITIONS.find(
    (t) => t.from === from && t.to === to && t.actors[kind].includes(actor),
  );
}
