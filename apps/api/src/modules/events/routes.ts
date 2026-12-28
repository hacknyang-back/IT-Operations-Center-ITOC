import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { AppError } from '../../lib/errors.ts';
import { type AuthOptions, currentSession, requireSession } from '../../plugins/auth.ts';
import { mySessionTickets } from '../intake/access.ts';
import type { Live } from './live.ts';

export const eventRoutes: FastifyPluginAsyncZod<AuthOptions & { live: Live }> = async (
  app,
  { live, sessionSecret },
) => {
  app.get('/events', { config: { access: 'ticket.readAll' } }, async (req, reply) => {
    const { id: key, user } = requireSession(req);
    await live.open(reply, {
      pool: 'staff',
      key,
      wants: (topic) => ['tickets', 'seats', 'ai', `user:${user.id}`].includes(topic),
      guards: (topic) => topic === `session:${user.id}`,
      recheck: async () => {
        const now = await currentSession(req, sessionSecret);
        // 역할이 바뀌면 끊는다. 화면이 다시 이으면서 새 권한으로 모두 새로 읽는다.
        return now?.user.role === user.role && !now.user.mustChangePassword;
      },
    });
  });

  /** 직원 화면. 이 브라우저가 확인코드로 연 요청에서 직원이 볼 수 있는 것이 바뀔 때만 알린다. */
  app.get(
    '/intake/events',
    { config: { access: 'requester', rateLimit: { max: 120, timeWindow: 60_000 } } },
    async (req, reply) => {
      let mine = new Set<string>();
      const recheck = async () => {
        mine = new Set((await mySessionTickets(app.db, req)).map((id) => `request:${id}`));
        return mine.size > 0;
      };
      if (!(await recheck())) throw new AppError('NOT_FOUND');
      await live.open(reply, {
        pool: 'requester',
        key: req.ip,
        wants: (topic) => mine.has(topic),
        // 확인코드가 다시 발급되면 같은 신호가 온다. 그때마다 아직 볼 수 있는지 확인한다.
        guards: (topic) => mine.has(topic),
        recheck,
      });
    },
  );
};
