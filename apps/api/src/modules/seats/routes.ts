import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  createSeatRequest,
  fillSeatsRequest,
  idParams,
  placeableAsset,
  seatMap,
  updateSeatRequest,
  versionRequest,
} from '@itoc/shared';
import { z } from 'zod';
import * as service from './service.ts';

const noContent = { 204: z.null() };

/** 자리 배치도. 대장에 등록된 자료를 자리로 보여 줄 뿐, 실제 네트워크를 찾지 않는다. */
export const seatRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const read = { access: 'employee.read' } as const;
  const write = { access: 'employee.write' } as const;

  app.get('/seats', { config: read, schema: { response: { 200: seatMap } } }, async () =>
    service.seatMap(db),
  );
  app.get(
    '/seats/assets',
    { config: write, schema: { response: { 200: z.array(placeableAsset) } } },
    async () => service.placeableAssets(db),
  );
  app.post(
    '/seats',
    {
      config: write,
      schema: { body: createSeatRequest, response: { 201: z.object({ id: z.int() }) } },
    },
    async (req, reply) => reply.code(201).send(await service.createSeat(db, req, req.body)),
  );
  app.post(
    '/seats/fill',
    {
      config: write,
      schema: { body: fillSeatsRequest, response: { 200: z.object({ seated: z.int() }) } },
    },
    async (req) => service.fillSeats(db, req, req.body.locationId),
  );
  app.patch(
    '/seats/:id',
    { config: write, schema: { params: idParams, body: updateSeatRequest, response: noContent } },
    async (req, reply) => {
      await service.updateSeat(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/seats/:id/delete',
    { config: write, schema: { params: idParams, body: versionRequest, response: noContent } },
    async (req, reply) => {
      await service.deleteSeat(db, req, req.params.id, req.body.version);
      return reply.code(204).send(null);
    },
  );
};
