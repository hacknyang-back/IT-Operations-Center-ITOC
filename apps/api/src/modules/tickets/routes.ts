import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  accessCodeResponse,
  accessCodeRequest,
  agent,
  answerFeedbackRequest,
  askFeedbackRequest,
  assignRequest,
  category,
  commentRequest,
  createdRequest,
  createdTicket,
  createInternalRequest,
  createTicketRequest,
  id,
  idParams,
  feedbackListItem,
  feedbackQuery,
  identityRequest,
  linkRequesterRequest,
  listOf,
  myAsset,
  readRequest,
  similarTicket,
  ticketCounts,
  ticketDetail,
  ticketFilter,
  ticketListItem,
  ticketListQuery,
  transitionRequest,
  updateTicketRequest,
  workLogRequest,
} from '@itoc/shared';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { readSnapshot } from '../../db/client.ts';
import { categories } from '../../db/schema.ts';
import { requireSession } from '../../plugins/auth.ts';
import { employeeDevices } from '../intake/service.ts';
import {
  type AttachmentOptions,
  deleteAttachment,
  removeFiles,
  saveAttachment,
  sendAttachment,
} from './attachments.ts';
import { visibleTickets } from './filter.ts';
import { getTicket, listAgents, listTickets, similarTickets } from './queries.ts';
import * as service from './service.ts';
import { ticketCounts as countByStatus } from '../reports/metrics.ts';
import * as feedback from './feedback.ts';

const noContent = { 204: z.null() };

export const ticketRoutes: FastifyPluginAsyncZod<AttachmentOptions> = async (app, options) => {
  const { attachmentDir } = options;
  const { db } = app;
  const read = { access: 'ticket.readAll' } as const;
  const work = { access: 'ticket.work' } as const;

  // ── 선택 목록 ──
  app.get(
    '/categories',
    { config: read, schema: { response: { 200: z.array(category) } } },
    async () =>
      db
        .select()
        .from(categories)
        .where(eq(categories.isActive, true))
        .orderBy(categories.sortOrder),
  );
  app.get('/agents', { config: work, schema: { response: { 200: z.array(agent) } } }, async (req) =>
    listAgents(db, requireSession(req).user),
  );
  app.get(
    '/people/:id/devices',
    { config: work, schema: { params: idParams, response: { 200: z.array(myAsset) } } },
    async (req) => employeeDevices(db, req.params.id),
  );

  // ── 요청·자체 업무 ──
  app.get(
    '/tickets',
    {
      config: read,
      schema: { querystring: ticketListQuery, response: { 200: listOf(ticketListItem) } },
    },
    async (req) => readSnapshot(db, (tx) => listTickets(tx, requireSession(req).user, req.query)),
  );
  app.post(
    '/tickets',
    { config: work, schema: { body: createTicketRequest, response: { 201: createdRequest } } },
    async (req, reply) =>
      reply.code(201).send(await service.createRequest(db, requireSession(req).user, req.body)),
  );
  app.post(
    '/tickets/internal',
    {
      config: { access: 'ticket.createInternal' },
      schema: { body: createInternalRequest, response: { 201: createdTicket } },
    },
    async (req, reply) =>
      reply.code(201).send(await service.createInternal(db, requireSession(req).user, req.body)),
  );
  app.get(
    '/tickets/counts',
    { config: read, schema: { querystring: ticketFilter, response: { 200: ticketCounts } } },
    async (req) => countByStatus(db, requireSession(req).user, req.query),
  );
  app.get(
    '/tickets/:id',
    { config: read, schema: { params: idParams, response: { 200: ticketDetail } } },
    async (req) => readSnapshot(db, (tx) => getTicket(tx, requireSession(req).user, req.params.id)),
  );
  app.get(
    '/tickets/:id/similar',
    { config: work, schema: { params: idParams, response: { 200: z.array(similarTicket) } } },
    async (req) =>
      readSnapshot(db, (tx) => similarTickets(tx, requireSession(req).user, req.params.id)),
  );
  app.patch(
    '/tickets/:id',
    { config: work, schema: { params: idParams, body: updateTicketRequest, response: noContent } },
    async (req, reply) => {
      await service.updateTicket(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/assignee',
    { config: work, schema: { params: idParams, body: assignRequest, response: noContent } },
    async (req, reply) => {
      await service.assign(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/transitions',
    { config: read, schema: { params: idParams, body: transitionRequest, response: noContent } },
    async (req, reply) => {
      await service.transition(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/comments',
    { config: read, schema: { params: idParams, body: commentRequest, response: noContent } },
    async (req, reply) => {
      await service.addComment(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );

  app.delete(
    '/comments/:id',
    { config: read, schema: { params: idParams, response: noContent } },
    async (req, reply) => {
      await service.deleteComment(db, req, requireSession(req).user, { commentId: req.params.id });
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/read',
    { config: read, schema: { params: idParams, body: readRequest, response: noContent } },
    async (req, reply) => {
      await service.markRead(db, requireSession(req).user, req.params.id, req.body.upTo);
      return reply.code(204).send(null);
    },
  );

  // ── 동료에게 묻기 ──
  app.get(
    '/feedback',
    {
      config: work,
      schema: { querystring: feedbackQuery, response: { 200: listOf(feedbackListItem) } },
    },
    async (req) =>
      readSnapshot(db, (tx) => feedback.listFeedback(tx, requireSession(req).user, req.query)),
  );
  app.post(
    '/tickets/:id/feedback',
    { config: work, schema: { params: idParams, body: askFeedbackRequest, response: noContent } },
    async (req, reply) => {
      await feedback.ask(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/feedback/:id/answer',
    {
      config: work,
      schema: { params: idParams, body: answerFeedbackRequest, response: noContent },
    },
    async (req, reply) => {
      await feedback.answer(db, requireSession(req).user, req.params.id, req.body.answer);
      return reply.code(204).send(null);
    },
  );
  app.delete(
    '/feedback/:id',
    { config: work, schema: { params: idParams, response: noContent } },
    async (req, reply) => {
      await feedback.withdraw(db, req, requireSession(req).user, req.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/tickets/:id/requester',
    { config: work, schema: { params: idParams, body: linkRequesterRequest, response: noContent } },
    async (req, reply) => {
      await service.linkRequester(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/identity',
    { config: work, schema: { params: idParams, body: identityRequest, response: noContent } },
    async (req, reply) => {
      await service.verifyIdentity(db, req, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/access-code',
    {
      config: work,
      schema: { params: idParams, body: accessCodeRequest, response: { 200: accessCodeResponse } },
    },
    async (req) =>
      service.reissueAccessCode(db, req, requireSession(req).user, req.params.id, req.body.version),
  );

  const assetLink = z.object({ id, assetId: id });
  app.put(
    '/tickets/:id/assets/:assetId',
    { config: work, schema: { params: assetLink, response: noContent } },
    async (req, reply) => {
      const { id: ticketId, assetId } = req.params;
      await service.setAssetLink(db, requireSession(req).user, ticketId, assetId, true);
      return reply.code(204).send(null);
    },
  );
  app.delete(
    '/tickets/:id/assets/:assetId',
    { config: work, schema: { params: assetLink, response: noContent } },
    async (req, reply) => {
      const { id: ticketId, assetId } = req.params;
      await service.setAssetLink(db, requireSession(req).user, ticketId, assetId, false);
      return reply.code(204).send(null);
    },
  );

  // ── 작업 시간 ──
  app.post(
    '/tickets/:id/work-logs',
    {
      config: work,
      schema: {
        params: idParams,
        body: workLogRequest,
        response: { 201: z.object({ id: z.int() }) },
      },
    },
    async (req, reply) =>
      reply
        .code(201)
        .send(await service.addWorkLog(db, requireSession(req).user, req.params.id, req.body)),
  );
  app.delete(
    '/work-logs/:id',
    { config: work, schema: { params: idParams, response: noContent } },
    async (req, reply) => {
      const keys = await service.deleteWorkLog(db, req, requireSession(req).user, req.params.id);
      await removeFiles(attachmentDir, keys);
      return reply.code(204).send(null);
    },
  );

  // ── 첨부 ──
  app.post(
    '/tickets/:id/attachments',
    {
      config: work,
      schema: {
        params: idParams,
        querystring: z.object({ workLogId: id.optional() }),
        response: noContent,
      },
    },
    async (req, reply) => {
      const { user } = requireSession(req);
      await saveAttachment(db, options, req, user, req.params.id, req.query);
      return reply.code(204).send(null);
    },
  );
  app.get('/attachments/:id', { config: read, schema: { params: idParams } }, async (req, reply) =>
    sendAttachment(
      db,
      attachmentDir,
      reply,
      req.params.id,
      visibleTickets(requireSession(req).user),
    ),
  );
  app.delete(
    '/attachments/:id',
    { config: work, schema: { params: idParams, response: noContent } },
    async (req, reply) => {
      const { user } = requireSession(req);
      await deleteAttachment(db, attachmentDir, req, user, { attachmentId: req.params.id });
      return reply.code(204).send(null);
    },
  );
};
