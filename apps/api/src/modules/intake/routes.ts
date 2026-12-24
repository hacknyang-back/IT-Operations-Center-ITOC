import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  accessRequest,
  commentRequest,
  employeeHint as employeeHintSchema,
  idParams,
  intakeContext,
  intakeCreated,
  intakeRequest,
  lookupEmployeeRequest,
  myTicket,
  requesterTicket,
  requesterTransition,
  ticketNo,
} from '@itoc/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { categories, departments, tickets } from '../../db/schema.ts';
import { hashAccessCode } from '../../lib/access-code.ts';
import { AppError } from '../../lib/errors.ts';
import { type AuthOptions, safeEqual } from '../../plugins/auth.ts';
import {
  type AttachmentOptions,
  deleteAttachment,
  saveAttachment,
  sendAttachment,
} from '../tickets/attachments.ts';
import { addComment, deleteComment, transition } from '../tickets/service.ts';
import { forgetAll, forgetTicket, issueFormToken, myTicketId, rememberTicket } from './access.ts';
import {
  deviceByIp,
  employeeHint,
  getMyTicket,
  myAttachments,
  myTickets,
  submit,
} from './service.ts';

const noContent = { 204: z.null() };
const params = z.object({ ticketNo });
const itemParams = params.extend(idParams.shape);

/** 로그인 없는 직원 접수. 사내망 전체가 부를 수 있으므로 모든 라우트에 IP당 횟수 제한을 둔다. */
export const intakeRoutes: FastifyPluginAsyncZod<AuthOptions & AttachmentOptions> = async (
  app,
  { attachmentDir, minFreeBytes, ...auth },
) => {
  const { db } = app;
  // 여러 직원이 한 IP를 함께 쓰는 망(NAT·가상 데스크톱)에서도 정상 접수는 막히지 않을 만큼 넉넉하게 잡는다.
  const limited = (max: number, minutes = 1) =>
    ({
      access: 'requester',
      rateLimit: { max, timeWindow: minutes * 60_000 },
    }) as const;

  app.get(
    '/context',
    { config: limited(120), schema: { response: { 200: intakeContext } } },
    async (req) => {
      const found = await deviceByIp(db, req);
      return {
        formToken: issueFormToken(auth.sessionSecret),
        categories: await db
          .select()
          .from(categories)
          .where(and(eq(categories.kind, 'REQUEST'), eq(categories.isActive, true)))
          .orderBy(categories.sortOrder),
        departments: await db
          .select()
          .from(departments)
          .where(eq(departments.isActive, true))
          .orderBy(departments.name),
        device: found,
        owner: found?.employeeId ? await employeeHint(db, { id: found.employeeId }) : null,
      };
    },
  );

  // 사번이 주소나 접속 기록에 남지 않도록 POST로 받는다.
  app.post(
    '/employee',
    {
      config: limited(30),
      schema: { body: lookupEmployeeRequest, response: { 200: employeeHintSchema } },
    },
    async (req) => {
      const hint = await employeeHint(db, req.body);
      if (!hint) throw new AppError('EMPLOYEE_NOT_FOUND');
      return hint;
    },
  );

  app.post(
    '/tickets',
    {
      config: limited(60, 10),
      schema: { body: intakeRequest, response: { 201: intakeCreated } },
    },
    async (req, reply) => {
      const created = await submit(db, req, req.body, auth.sessionSecret, (tx, ticketId) =>
        rememberTicket(tx, req, reply, auth, ticketId, req.body.remember),
      );
      return reply.code(201).send(created);
    },
  );

  app.post(
    '/access',
    { config: limited(20), schema: { body: accessRequest, response: noContent } },
    async (req, reply) => {
      const { ticketNo: no, accessCode, remember } = req.body;
      const accessCodeHash = hashAccessCode(accessCode);
      const [ticket] = await db
        .select({ id: tickets.id, accessCodeHash: tickets.accessCodeHash })
        .from(tickets)
        .where(eq(tickets.ticketNo, no));
      // 번호가 없는 것과 코드가 틀린 것을 구분해 알려주지 않는다.
      if (!safeEqual(ticket?.accessCodeHash ?? '', accessCodeHash) || !ticket)
        throw new AppError('INVALID_ACCESS_CODE');
      await db.transaction(async (tx) => {
        // 맞은 코드도 저장하기 직전에 행을 잠그고 다시 본다. 그 사이 재발급됐으면 옛 코드로 열리지 않게 한다.
        const [current] = await tx
          .select({ id: tickets.id })
          .from(tickets)
          .where(and(eq(tickets.id, ticket.id), eq(tickets.accessCodeHash, accessCodeHash)))
          .for('share');
        if (!current) throw new AppError('INVALID_ACCESS_CODE');
        await rememberTicket(tx, req, reply, auth, ticket.id, remember);
      });
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/tickets',
    { config: limited(240), schema: { response: { 200: z.array(myTicket) } } },
    async (req) => myTickets(db, req),
  );
  app.delete(
    '/tickets',
    { config: limited(30), schema: { response: noContent } },
    async (req, reply) => {
      await forgetAll(db, req, reply, auth);
      return reply.code(204).send(null);
    },
  );
  app.get(
    '/tickets/:ticketNo',
    { config: limited(240), schema: { params, response: { 200: requesterTicket } } },
    async (req) => getMyTicket(db, req, req.params.ticketNo),
  );
  app.delete(
    '/tickets/:ticketNo',
    { config: limited(60), schema: { params, response: noContent } },
    async (req, reply) => {
      await forgetTicket(db, req, req.params.ticketNo);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:ticketNo/comments',
    {
      config: limited(60),
      schema: { params, body: commentRequest.pick({ body: true }), response: noContent },
    },
    async (req, reply) => {
      const { ticketNo: no } = req.params;
      const comment = { body: req.body.body, isInternal: false };
      await addComment(db, 'REQUESTER', await myTicketId(db, req, no), comment, (tx) =>
        myTicketId(tx, req, no),
      );
      return reply.code(204).send(null);
    },
  );
  app.delete(
    '/tickets/:ticketNo/comments/:id',
    { config: limited(60), schema: { params: itemParams, response: noContent } },
    async (req, reply) => {
      const { ticketNo: no, id: commentId } = req.params;
      const ticketId = await myTicketId(db, req, no);
      await deleteComment(db, req, 'REQUESTER', { ticketId, commentId }, (tx) =>
        myTicketId(tx, req, no),
      );
      return reply.code(204).send(null);
    },
  );
  app.delete(
    '/tickets/:ticketNo/attachments/:id',
    { config: limited(60), schema: { params: itemParams, response: noContent } },
    async (req, reply) => {
      const { ticketNo: no, id: attachmentId } = req.params;
      const target = { ticketId: await myTicketId(db, req, no), attachmentId };
      await deleteAttachment(db, attachmentDir, req, 'REQUESTER', target, (tx) =>
        myTicketId(tx, req, no),
      );
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:ticketNo/transitions',
    { config: limited(60), schema: { params, body: requesterTransition, response: noContent } },
    async (req, reply) => {
      const { ticketNo: no } = req.params;
      await transition(db, 'REQUESTER', await myTicketId(db, req, no), req.body, (tx) =>
        myTicketId(tx, req, no),
      );
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:ticketNo/attachments',
    { config: limited(100, 10), schema: { params, response: noContent } },
    async (req, reply) => {
      const { ticketNo: no } = req.params;
      const store = { attachmentDir, minFreeBytes };
      await saveAttachment(db, store, req, 'REQUESTER', await myTicketId(db, req, no), {
        recheck: (tx) => myTicketId(tx, req, no),
      });
      return reply.code(204).send(null);
    },
  );
  app.get(
    '/attachments/:id',
    { config: limited(120), schema: { params: idParams } },
    async (req, reply) =>
      sendAttachment(db, attachmentDir, reply, req.params.id, myAttachments(db, req)),
  );
};
