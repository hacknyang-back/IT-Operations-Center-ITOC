import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  assetDetail,
  assetFilter,
  assetListItem,
  assetListQuery,
  assetStatusRequest,
  assignAssetRequest,
  createAssetRequest,
  idParams,
  importRequest,
  importResult,
  listOf,
  returnAssetRequest,
  updateAssetRequest,
} from '@itoc/shared';
import { z } from 'zod';
import { readSnapshot } from '../../db/client.ts';
import { writeAudit } from '../../lib/audit.ts';
import { csvReply, IMPORT_BODY_LIMIT } from '../../lib/csv-reply.ts';
import { requireSession } from '../../plugins/auth.ts';
import * as service from './service.ts';

const noContent = { 204: z.null() };

export const assetRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const read = { access: 'asset.read' } as const;
  const write = { access: 'asset.write' } as const;

  app.get(
    '/assets',
    {
      config: read,
      schema: { querystring: assetListQuery, response: { 200: listOf(assetListItem) } },
    },
    async (req) => readSnapshot(db, (tx) => service.listAssets(tx, req.query)),
  );
  app.get(
    '/assets/export',
    { config: read, schema: { querystring: assetFilter } },
    async (req, reply) => {
      const csv = await service.exportAssets(db, req.query, requireSession(req).user.locale);
      return csvReply(reply, 'assets', csv, () =>
        writeAudit(db, req, { action: 'ASSET_EXPORT', after: req.query }),
      );
    },
  );
  app.post(
    '/assets/import',
    {
      config: write,
      bodyLimit: IMPORT_BODY_LIMIT,
      schema: { body: importRequest, response: { 200: importResult } },
    },
    async (req) => service.importAssets(db, req, requireSession(req).user.id, req.body),
  );
  app.get(
    '/assets/:id',
    { config: read, schema: { params: idParams, response: { 200: assetDetail } } },
    async (req) => service.getAsset(db, req.params.id),
  );
  app.post(
    '/assets',
    {
      config: write,
      schema: { body: createAssetRequest, response: { 201: z.object({ id: z.int() }) } },
    },
    async (req, reply) => reply.code(201).send(await service.createAsset(db, req, req.body)),
  );
  app.patch(
    '/assets/:id',
    { config: write, schema: { params: idParams, body: updateAssetRequest, response: noContent } },
    async (req, reply) => {
      await service.updateAsset(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/assets/:id/assign',
    { config: write, schema: { params: idParams, body: assignAssetRequest, response: noContent } },
    async (req, reply) => {
      await service.assignAsset(db, req, requireSession(req).user.id, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/assets/:id/return',
    { config: write, schema: { params: idParams, body: returnAssetRequest, response: noContent } },
    async (req, reply) => {
      await service.returnAsset(db, req, requireSession(req).user.id, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/assets/:id/status',
    { config: write, schema: { params: idParams, body: assetStatusRequest, response: noContent } },
    async (req, reply) => {
      await service.setAssetStatus(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
};
