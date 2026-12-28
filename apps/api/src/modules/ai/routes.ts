import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  aiContext,
  CHECK_BODY_LIMIT,
  checkCodeIssued,
  checkCodeRequest,
  checkDetail,
  checkListQuery,
  checkProgress as progressSchema,
  checkProgressRequest,
  checkReceipt,
  checkRow,
  checkSubmission,
  idParams,
  linkCheckRequest,
  listOf,
  pcList,
  pcListQuery,
} from '@itoc/shared';
import { z } from 'zod';
import { appSettings } from '../../db/schema.ts';
import type { AuthOptions } from '../../plugins/auth.ts';
import {
  checkProgress,
  getCheck,
  issueCode,
  linkCheck,
  listChecks,
  listPcs,
  submitCheck,
} from './checks.ts';

const noContent = { 204: z.null() };

/** 로그인 없는 직원의 "AI 사용" 탭과 점검 프로그램. */
export const aiIntakeRoutes: FastifyPluginAsyncZod<AuthOptions> = async (
  app,
  { sessionSecret },
) => {
  const { db } = app;
  const limited = (max: number) =>
    ({ access: 'requester', rateLimit: { max, timeWindow: 60_000 } }) as const;

  app.get(
    '/context',
    { config: limited(120), schema: { response: { 200: aiContext } } },
    async () => {
      const [row] = await db.select({ helpPhone: appSettings.helpPhone }).from(appSettings);
      return { helpPhone: row?.helpPhone ?? null };
    },
  );
  app.post(
    '/check-codes',
    { config: limited(20), schema: { body: checkCodeRequest, response: { 201: checkCodeIssued } } },
    async (req, reply) => reply.code(201).send(await issueCode(db, req, req.body.platform)),
  );
  app.post(
    '/checks',
    {
      config: limited(20),
      bodyLimit: CHECK_BODY_LIMIT,
      schema: { body: checkSubmission, response: { 200: checkReceipt } },
    },
    async (req) => submitCheck(db, req, req.body, sessionSecret),
  );
  // 코드가 주소나 접속 기록에 남지 않도록 POST로 받는다.
  app.post(
    '/checks/progress',
    {
      config: limited(120),
      schema: { body: checkProgressRequest, response: { 200: progressSchema } },
    },
    async (req) => checkProgress(db, req.body.code),
  );
};

/** IT팀의 "AI 보안" 화면 */
export const aiRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const read = { access: 'ai.read' } as const;
  const manage = { access: 'ai.manage' } as const;

  app.get(
    '/pcs',
    { config: read, schema: { querystring: pcListQuery, response: { 200: pcList } } },
    async (req) => listPcs(db, req.query),
  );
  app.get(
    '/checks',
    {
      config: read,
      schema: { querystring: checkListQuery, response: { 200: listOf(checkRow) } },
    },
    async (req) => listChecks(db, req.query),
  );
  app.get(
    '/checks/:id',
    { config: read, schema: { params: idParams, response: { 200: checkDetail } } },
    async (req) => getCheck(db, req.params.id),
  );
  app.post(
    '/checks/:id/link',
    { config: manage, schema: { params: idParams, body: linkCheckRequest, response: noContent } },
    async (req, reply) => {
      await linkCheck(db, req, req.params.id, req.body.assetId);
      return reply.code(204).send(null);
    },
  );
};
