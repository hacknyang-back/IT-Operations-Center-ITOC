import {
  type CurrentUser,
  type FeedbackFilter,
  type feedbackQuery,
  isOpen,
  MAX_FEEDBACK,
} from '@itoc/shared';
import { and, count, desc, eq, isNotNull, isNull, or } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { ticketFeedback, tickets, users } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { notify } from '../notifications/service.ts';
import { inDays, isOpenTicket, ticketConditions, visibleTickets } from './filter.ts';
import { assertEditable, lockTicket, type Tx } from './service.ts';

/**
 * 동료에게 묻기. 직원에게 가는 메시지와 표가 다르고, 직원용 모듈(modules/intake)은 이 표를 읽지 않는다.
 */

type User = Pick<CurrentUser, 'id' | 'role'>;

const asker = alias(users, 'asker');
const answerer = alias(users, 'answerer');

const columns = {
  id: ticketFeedback.id,
  askedBy: ticketFeedback.askedBy,
  askedByName: asker.name,
  askedTo: ticketFeedback.askedTo,
  askedToName: answerer.name,
  question: ticketFeedback.question,
  answer: ticketFeedback.answer,
  createdAt: ticketFeedback.createdAt,
  answeredAt: ticketFeedback.answeredAt,
};

const participants = (id: number) =>
  or(eq(ticketFeedback.askedBy, id), eq(ticketFeedback.askedTo, id));

/** 재배정된 담당자는 도착한 답을 이어서 처리해야 한다. 그 밖의 담당자는 자기 대화만 본다. */
export const feedbackOf = (
  db: Pick<Db, 'select'>,
  ticketId: number,
  user: User,
  assigneeId: number | null,
) =>
  db
    .select(columns)
    .from(ticketFeedback)
    .innerJoin(asker, eq(asker.id, ticketFeedback.askedBy))
    .innerJoin(answerer, eq(answerer.id, ticketFeedback.askedTo))
    .where(
      and(
        eq(ticketFeedback.ticketId, ticketId),
        user.role === 'AGENT' && assigneeId !== user.id ? participants(user.id) : undefined,
      ),
    )
    .orderBy(ticketFeedback.id);

export function ask(
  db: Db,
  user: User,
  ticketId: number,
  body: { askedTo: number; question: string },
) {
  return db.transaction(async (tx) => {
    const ticket = await lockTicket(tx, user, ticketId);
    if (!isOpen(ticket.status)) throw new AppError('TRANSITION_NOT_ALLOWED');
    if (ticket.assigneeId !== user.id) throw new AppError('NOT_ASSIGNEE');
    if (body.askedTo === user.id) throw new AppError('INVALID_REFERENCE');
    const [colleague] = await tx
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.id, body.askedTo), eq(users.isActive, true)));
    if (!colleague) throw new AppError('INVALID_REFERENCE');
    // 부탁했다고 볼 수 있는 범위가 넓어지지 않는다. 민감 요청은 이미 볼 수 있는 사람에게만 묻는다.
    const [visible] = await tx
      .select({ id: tickets.id })
      .from(tickets)
      .where(and(eq(tickets.id, ticketId), visibleTickets(colleague)));
    if (!visible) throw new AppError('FEEDBACK_NOT_VISIBLE');
    const [asked] = await tx
      .select({ n: count() })
      .from(ticketFeedback)
      .where(eq(ticketFeedback.ticketId, ticketId));
    if ((asked?.n ?? 0) >= MAX_FEEDBACK) throw new AppError('TOO_MANY_FEEDBACK');
    await tx
      .insert(ticketFeedback)
      .values({ ticketId, askedBy: user.id, ...body, createdAt: new Date() });
    await notify(tx, { to: colleague.id, actorId: user.id, type: 'FEEDBACK_ASKED', ticket });
  });
}

/** 요청을 먼저 잠근 뒤 부탁을 읽는다. 볼 수 없는 요청이거나 내 것이 아니면 있는지도 알려 주지 않는다. */
async function lockFeedback(
  tx: Tx,
  user: User,
  feedbackId: number,
  mine: typeof ticketFeedback.askedBy | typeof ticketFeedback.askedTo,
) {
  const where = and(eq(ticketFeedback.id, feedbackId), eq(mine, user.id));
  const [found] = await tx
    .select({ ticketId: ticketFeedback.ticketId })
    .from(ticketFeedback)
    .where(where);
  if (!found) throw new AppError('NOT_FOUND');
  const ticket = await lockTicket(tx, user, found.ticketId);
  assertEditable(ticket);
  const [row] = await tx.select().from(ticketFeedback).where(where);
  if (!row) throw new AppError('NOT_FOUND');
  if (row.answer !== null) throw new AppError('FEEDBACK_ANSWERED');
  return { row, ticket };
}

export function answer(db: Db, user: User, feedbackId: number, text: string) {
  return db.transaction(async (tx) => {
    const { ticket } = await lockFeedback(tx, user, feedbackId, ticketFeedback.askedTo);
    await tx
      .update(ticketFeedback)
      .set({ answer: text, answeredAt: new Date() })
      .where(eq(ticketFeedback.id, feedbackId));
    // 그 사이 담당자가 바뀌었으면 답이 필요한 사람은 새 담당자다. 옛 담당자는 이 요청을 볼 수 없을 수도 있다.
    await notify(tx, {
      to: ticket.assigneeId,
      actorId: user.id,
      type: 'FEEDBACK_ANSWERED',
      ticket,
    });
  });
}

/** 잘못 물었을 때. 답이 달린 뒤에는 답한 사람의 실적이므로 지울 수 없다. */
export function withdraw(db: Db, req: FastifyRequest, user: User, feedbackId: number) {
  return db.transaction(async (tx) => {
    const { row } = await lockFeedback(tx, user, feedbackId, ticketFeedback.askedBy);
    await tx.delete(ticketFeedback).where(eq(ticketFeedback.id, feedbackId));
    await writeAudit(tx, req, {
      action: 'FEEDBACK_WITHDRAW',
      entityType: 'ticket',
      entityId: row.ticketId,
      after: { feedbackId, askedTo: row.askedTo },
    });
  });
}

/**
 * 목록과 보고서의 숫자가 같은 조건을 쓴다. 볼 수 없는 요청의 것은 빠지고,
 * 담당자는 자기가 주고받은 것만 본다. 팀장·관리자는 답한 사람을 골라 남의 것도 본다.
 */
export function feedbackConditions(user: User, f: FeedbackFilter) {
  const mine = participants(user.id);
  const answered = f.answeredBy !== undefined || f.answeredFrom || f.answeredTo;
  return and(
    visibleTickets(user),
    ticketConditions(
      { kind: f.kind, categoryId: f.categoryId, departmentId: f.departmentId },
      user.id,
    ),
    f.view === 'todo'
      ? and(eq(ticketFeedback.askedTo, user.id), isNull(ticketFeedback.answer), isOpenTicket())
      : undefined,
    user.role === 'AGENT' || !answered ? mine : undefined,
    f.answeredBy === undefined ? undefined : eq(ticketFeedback.askedTo, f.answeredBy),
    answered ? isNotNull(ticketFeedback.answeredAt) : undefined,
    inDays(ticketFeedback.answeredAt, f.answeredFrom, f.answeredTo),
  );
}

export async function listFeedback(
  db: Pick<Db, 'select'>,
  user: User,
  { page, pageSize, ...filter }: z.output<typeof feedbackQuery>,
) {
  const where = feedbackConditions(user, filter);
  const [total] = await db
    .select({ n: count() })
    .from(ticketFeedback)
    .innerJoin(tickets, eq(tickets.id, ticketFeedback.ticketId))
    .where(where);
  const items = await db
    .select({
      ...columns,
      ticketId: tickets.id,
      ticketNo: tickets.ticketNo,
      ticketTitle: tickets.title,
      ticketStatus: tickets.status,
    })
    .from(ticketFeedback)
    .innerJoin(tickets, eq(tickets.id, ticketFeedback.ticketId))
    .innerJoin(asker, eq(asker.id, ticketFeedback.askedBy))
    .innerJoin(answerer, eq(answerer.id, ticketFeedback.askedTo))
    .where(where)
    .orderBy(desc(ticketFeedback.id))
    .limit(pageSize)
    .offset((page - 1) * pageSize);
  return { items, total: total?.n ?? 0 };
}
