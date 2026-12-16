import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  agent,
  assignRequest,
  category,
  commentRequest,
  createdTicket,
  createInternalRequest,
  createTicketRequest,
  id,
  idParams,
  listOf,
  myAsset,
  person,
  similarTicket,
  ticketDetail,
  ticketListItem,
  ticketListQuery,
  transitionRequest,
  updateTicketRequest,
  workLogRequest,
} from '@itoc/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import { z } from 'zod';
import { assets, categories, departments, users } from '../../db/schema.ts';
import { requireSession } from '../../plugins/auth.ts';
import { removeFiles, saveAttachment, sendAttachment } from './attachments.ts';
import { likePattern } from './filter.ts';
import { getTicket, listAgents, listTickets, similarTickets } from './queries.ts';
import * as service from './service.ts';

const noContent = { 204: z.null() };

export const ticketRoutes: FastifyPluginAsyncZod<{ attachmentDir: string }> = async (
  app,
  { attachmentDir },
) => {
  const { db } = app;
  const own = { access: 'ticket.own' } as const;
  const work = { access: 'ticket.work' } as const;

  // ── 선택 목록 ──
  app.get(
    '/categories',
    { config: own, schema: { response: { 200: z.array(category) } } },
    async () =>
      db
        .select()
        .from(categories)
        .where(eq(categories.isActive, true))
        .orderBy(categories.sortOrder),
  );
  app.get(
    '/departments',
    {
      config: work,
      schema: { response: { 200: z.array(z.object({ id: z.int(), name: z.string() })) } },
    },
    async () => db.select().from(departments).orderBy(departments.name),
  );
  app.get('/agents', { config: work, schema: { response: { 200: z.array(agent) } } }, async () =>
    listAgents(db),
  );
  app.get(
    '/people',
    {
      config: work,
      schema: {
        querystring: z.object({ q: z.string().trim().min(1).max(50) }),
        response: { 200: z.array(person) },
      },
    },
    async (req) =>
      db
        .select({ id: users.id, name: users.name, departmentName: departments.name })
        .from(users)
        .leftJoin(departments, eq(departments.id, users.departmentId))
        .where(
          and(
            eq(users.isActive, true),
            sql`(${users.name} ILIKE ${likePattern(req.query.q)} OR ${users.employeeNo} ILIKE ${likePattern(req.query.q)} OR ${departments.name} ILIKE ${likePattern(req.query.q)})`,
          ),
        )
        .orderBy(users.name, users.id)
        .limit(20),
  );
  app.get(
    '/my-assets',
    {
      config: own,
      schema: {
        // 대신 등록할 때는 IT팀이 그 직원의 장비를 고른다.
        querystring: z.object({ userId: id.optional() }),
        response: { 200: z.array(myAsset) },
      },
    },
    async (req) => {
      const { user } = requireSession(req);
      const owner = service.isStaff(user) ? (req.query.userId ?? user.id) : user.id;
      return db
        .select({
          id: assets.id,
          assetTag: assets.assetTag,
          type: assets.type,
          manufacturer: assets.manufacturer,
          model: assets.model,
          shared: sql<boolean>`${assets.currentUserId} IS DISTINCT FROM ${owner}`,
        })
        .from(assets)
        .where(and(service.ownAssets(owner), ne(assets.status, 'RETIRED')))
        .orderBy(sql`6`, assets.type, assets.assetTag);
    },
  );

  // ── 요청·자체 업무 ──
  app.get(
    '/tickets',
    {
      config: own,
      schema: { querystring: ticketListQuery, response: { 200: listOf(ticketListItem) } },
    },
    async (req) => listTickets(db, requireSession(req).user, req.query),
  );
  app.post(
    '/tickets',
    { config: own, schema: { body: createTicketRequest, response: { 201: createdTicket } } },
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
    '/tickets/:id',
    { config: own, schema: { params: idParams, response: { 200: ticketDetail } } },
    async (req) => getTicket(db, requireSession(req).user, req.params.id),
  );
  app.get(
    '/tickets/:id/similar',
    { config: work, schema: { params: idParams, response: { 200: z.array(similarTicket) } } },
    async (req) => similarTickets(db, requireSession(req).user, req.params.id),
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
    { config: own, schema: { params: idParams, body: transitionRequest, response: noContent } },
    async (req, reply) => {
      await service.transition(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/tickets/:id/comments',
    { config: own, schema: { params: idParams, body: commentRequest, response: noContent } },
    async (req, reply) => {
      await service.addComment(db, requireSession(req).user, req.params.id, req.body);
      return reply.code(204).send(null);
    },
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
      config: own,
      schema: {
        params: idParams,
        querystring: z.object({ workLogId: id.optional() }),
        response: noContent,
      },
    },
    async (req, reply) => {
      const { user } = requireSession(req);
      await saveAttachment(db, attachmentDir, req, user, req.params.id, req.query.workLogId);
      return reply.code(204).send(null);
    },
  );
  app.get('/attachments/:id', { config: own, schema: { params: idParams } }, async (req, reply) =>
    sendAttachment(db, attachmentDir, reply, requireSession(req).user, req.params.id),
  );
};
