import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  changePasswordRequest,
  loginRequest,
  preferencesRequest,
  sessionResponse,
} from '@itoc/shared';
import { z } from 'zod';
import {
  type AuthOptions,
  csrfTokenFor,
  requireSession,
  SESSION_COOKIE,
} from '../../plugins/auth.ts';
import { changePassword, login, logout, updatePreferences } from './service.ts';

export const authRoutes: FastifyPluginAsyncZod<AuthOptions> = async (
  app,
  { sessionSecret, cookieSecure },
) => {
  const cookie = { path: '/', httpOnly: true, sameSite: 'strict', secure: cookieSecure } as const;
  const rateLimit = { max: 30, timeWindow: '1 minute' };

  app.post(
    '/login',
    {
      config: { access: 'public', rateLimit },
      schema: { body: loginRequest, response: { 200: sessionResponse } },
    },
    async (req, reply) => {
      const { token, expiresAt, user } = await login(app.db, req, req.body);
      void reply.setCookie(SESSION_COOKIE, token, { ...cookie, expires: expiresAt });
      return { user, csrfToken: csrfTokenFor(token, sessionSecret) };
    },
  );

  app.get(
    '/me',
    {
      config: { access: 'authenticated', allowPasswordChangePending: true },
      schema: { response: { 200: sessionResponse } },
    },
    async (req) => requireSession(req),
  );

  app.patch(
    '/me',
    {
      config: { access: 'authenticated', allowPasswordChangePending: true },
      schema: { body: preferencesRequest, response: { 204: z.null() } },
    },
    async (req, reply) => {
      await updatePreferences(app.db, requireSession(req).user.id, req.body);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/logout',
    {
      config: { access: 'authenticated', allowPasswordChangePending: true },
      schema: { response: { 204: z.null() } },
    },
    async (req, reply) => {
      await logout(app.db, req);
      return reply.clearCookie(SESSION_COOKIE, cookie).code(204).send(null);
    },
  );

  app.post(
    '/change-password',
    {
      config: { access: 'authenticated', allowPasswordChangePending: true, rateLimit },
      schema: { body: changePasswordRequest, response: { 204: z.null() } },
    },
    async (req, reply) => {
      await changePassword(app.db, req, req.body);
      return reply.code(204).send(null);
    },
  );
};
