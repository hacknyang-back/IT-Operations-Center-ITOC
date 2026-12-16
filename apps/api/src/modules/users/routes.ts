import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  createUserRequest,
  idParams,
  temporaryPasswordResponse,
  updateUserRequest,
  userListItem,
  versionRequest,
} from '@itoc/shared';
import { z } from 'zod';
import * as service from './service.ts';

/** IT팀 로그인 계정. 직원 대장은 modules/directory가 다룬다. */
export const userRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const config = { access: 'user.manage' } as const;

  app.get('/users', { config, schema: { response: { 200: z.array(userListItem) } } }, async () =>
    service.listUsers(db),
  );
  app.post(
    '/users',
    {
      config,
      schema: { body: createUserRequest, response: { 201: temporaryPasswordResponse } },
    },
    async (req, reply) => reply.code(201).send(await service.createUser(db, req, req.body)),
  );
  app.patch(
    '/users/:id',
    {
      config,
      schema: { params: idParams, body: updateUserRequest, response: { 204: z.null() } },
    },
    async (req, reply) => {
      await service.updateUser(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/users/:id/reset-password',
    {
      config,
      schema: {
        params: idParams,
        body: versionRequest,
        response: { 200: temporaryPasswordResponse },
      },
    },
    async (req) => service.resetPassword(db, req, req.params.id, req.body.version),
  );
};
