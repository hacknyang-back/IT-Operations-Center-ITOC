import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  aiContext,
  approvedList,
  blockListQuery,
  blockReport,
  blockRow,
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
  createDeviceRequest,
  decideSkillRequest,
  deviceCreated,
  deviceRow,
  idParams,
  linkCheckRequest,
  listOf,
  pcList,
  pcListQuery,
  skillList,
  skillListQuery,
  skillRequest,
  skillRequested,
} from '@itoc/shared';
import { z } from 'zod';
import { appSettings } from '../../db/schema.ts';
import { type AuthOptions, requireDevice, requireSession } from '../../plugins/auth.ts';
import {
  checkProgress,
  getCheck,
  issueCode,
  linkCheck,
  listChecks,
  listPcs,
  submitCheck,
} from './checks.ts';
import {
  createDevice,
  listBlocks,
  listDevices,
  markSeen,
  revokeDevice,
  saveBlocks,
} from './guard.ts';
import { approvedSkills, decideSkill, listSkills, requestSkill } from './skills.ts';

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
    async (req) => listChecks(db, requireSession(req).user, req.query),
  );
  app.get(
    '/checks/:id',
    { config: read, schema: { params: idParams, response: { 200: checkDetail } } },
    async (req) => getCheck(db, requireSession(req).user, req.params.id),
  );
  app.post(
    '/checks/:id/link',
    { config: manage, schema: { params: idParams, body: linkCheckRequest, response: noContent } },
    async (req, reply) => {
      await linkCheck(db, req, req.params.id, req.body.assetId);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/skills',
    { config: read, schema: { querystring: skillListQuery, response: { 200: skillList } } },
    async (req) => listSkills(db, req.query),
  );
  app.post(
    '/skills/:id/decision',
    { config: manage, schema: { params: idParams, body: decideSkillRequest, response: noContent } },
    async (req, reply) => {
      await decideSkill(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.get(
    '/blocks',
    {
      config: read,
      schema: { querystring: blockListQuery, response: { 200: listOf(blockRow) } },
    },
    async (req) => listBlocks(db, req.query),
  );
  app.get(
    '/devices',
    { config: read, schema: { response: { 200: z.array(deviceRow) } } },
    async () => listDevices(db),
  );
  app.post(
    '/devices',
    { config: manage, schema: { body: createDeviceRequest, response: { 201: deviceCreated } } },
    async (req, reply) => reply.code(201).send(await createDevice(db, req, req.body)),
  );
  app.post(
    '/devices/:id/revoke',
    { config: manage, schema: { params: idParams, response: noContent } },
    async (req, reply) => {
      await revokeDevice(db, req, req.params.id);
      return reply.code(204).send(null);
    },
  );
};

/** 개발자 PC의 문지기가 부른다. 승인 목록을 주고 막은 기록을 받을 뿐, PC에 명령을 내리지 않는다. */
export const aiGuardRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  // 한 주소 뒤에 여러 PC가 있을 수 있다. 넘어도 기록은 PC에 남아 있다가 다음에 온다.
  const config = { access: 'device', rateLimit: { max: 600, timeWindow: 60_000 } } as const;

  app.get('/approved', { config, schema: { response: { 200: approvedList } } }, async (req) => {
    await markSeen(db, requireDevice(req).id);
    return approvedSkills(db);
  });
  app.post(
    '/blocks',
    { config, bodyLimit: 32 * 1024, schema: { body: blockReport, response: noContent } },
    async (req, reply) => {
      await saveBlocks(db, requireDevice(req).id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.post(
    '/skill-requests',
    {
      config,
      bodyLimit: 8 * 1024,
      schema: { body: skillRequest, response: { 200: skillRequested } },
    },
    async (req) => requestSkill(db, requireDevice(req).id, req.body),
  );
};
