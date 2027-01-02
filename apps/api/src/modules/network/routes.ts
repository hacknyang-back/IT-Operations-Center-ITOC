import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  addressDetail,
  addressParams,
  createIpRequest,
  idParams,
  ipFilter,
  ipListItem,
  ipListQuery,
  listOf,
  releaseIpRequest,
  subnetDetail,
  subnetFields,
  subnetListItem,
  updateIpRequest,
  updateSubnetRequest,
  updateVlanRequest,
  versionRequest,
  vlan,
  vlanFields,
} from '@itoc/shared';
import { z } from 'zod';
import { readSnapshot } from '../../db/client.ts';
import { writeAudit } from '../../lib/audit.ts';
import { csvReply } from '../../lib/csv-reply.ts';
import { requireSession } from '../../plugins/auth.ts';
import * as service from './service.ts';

const created = { 201: z.object({ id: z.int() }) };
const noContent = { 204: z.null() };

export const networkRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const read = { access: 'network.read' } as const;
  const write = { access: 'network.write' } as const;

  app.get('/vlans', { config: read, schema: { response: { 200: z.array(vlan) } } }, async () =>
    service.listVlans(db),
  );
  app.post(
    '/vlans',
    { config: write, schema: { body: vlanFields, response: created } },
    async (req, reply) => reply.code(201).send(await service.createVlan(db, req, req.body)),
  );
  app.patch(
    '/vlans/:id',
    { config: write, schema: { params: idParams, body: updateVlanRequest, response: noContent } },
    async (req, reply) => {
      await service.updateVlan(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/vlans/:id/delete',
    { config: write, schema: { params: idParams, body: versionRequest, response: noContent } },
    async (req, reply) => {
      await service.deleteVlan(db, req, req.params.id, req.body.version);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/subnets',
    { config: read, schema: { response: { 200: z.array(subnetListItem) } } },
    async () => service.listSubnets(db),
  );
  app.get(
    '/subnets/:id',
    { config: read, schema: { params: idParams, response: { 200: subnetDetail } } },
    async (req) => service.getSubnet(db, req.params.id),
  );
  app.post(
    '/subnets',
    { config: write, schema: { body: subnetFields, response: created } },
    async (req, reply) => reply.code(201).send(await service.createSubnet(db, req, req.body)),
  );
  app.patch(
    '/subnets/:id',
    { config: write, schema: { params: idParams, body: updateSubnetRequest, response: noContent } },
    async (req, reply) => {
      await service.updateSubnet(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/subnets/:id/delete',
    { config: write, schema: { params: idParams, body: versionRequest, response: noContent } },
    async (req, reply) => {
      await service.deleteSubnet(db, req, req.params.id, req.body.version);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/ips',
    { config: read, schema: { querystring: ipListQuery, response: { 200: listOf(ipListItem) } } },
    async (req) => readSnapshot(db, (tx) => service.listIps(tx, req.query)),
  );
  app.get(
    '/ips/export',
    { config: read, schema: { querystring: ipFilter } },
    async (req, reply) => {
      const csv = await service.exportIps(db, req.query, requireSession(req).user.locale);
      return csvReply(reply, 'ips', csv, () =>
        writeAudit(db, req, { action: 'IP_EXPORT', after: req.query }),
      );
    },
  );
  app.get(
    '/addresses/:address',
    { config: read, schema: { params: addressParams, response: { 200: addressDetail } } },
    async (req) => service.getAddress(db, requireSession(req).user, req.params.address),
  );
  app.post(
    '/ips',
    { config: write, schema: { body: createIpRequest, response: created } },
    async (req, reply) =>
      reply.code(201).send(await service.createIp(db, req, requireSession(req).user.id, req.body)),
  );
  app.patch(
    '/ips/:id',
    { config: write, schema: { params: idParams, body: updateIpRequest, response: noContent } },
    async (req, reply) => {
      await service.updateIp(db, req, requireSession(req).user.id, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/ips/:id/release',
    { config: write, schema: { params: idParams, body: releaseIpRequest, response: noContent } },
    async (req, reply) => {
      await service.releaseIp(db, req, requireSession(req).user.id, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
};
