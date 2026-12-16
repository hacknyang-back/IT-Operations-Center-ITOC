import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { notificationList } from '@itoc/shared';
import { and, count, desc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { notifications, tickets } from '../../db/schema.ts';
import { requireSession } from '../../plugins/auth.ts';

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  const unreadOf = (userId: number) =>
    and(eq(notifications.userId, userId), isNull(notifications.readAt));

  app.get(
    '/notifications',
    { config: { access: 'ticket.readAll' }, schema: { response: { 200: notificationList } } },
    async (req) => {
      const me = requireSession(req).user.id;
      const [unread] = await app.db.select({ n: count() }).from(notifications).where(unreadOf(me));
      const items = await app.db
        .select({
          id: notifications.id,
          type: notifications.type,
          message: notifications.message,
          ticketId: notifications.ticketId,
          ticketNo: tickets.ticketNo,
          readAt: notifications.readAt,
          createdAt: notifications.createdAt,
        })
        .from(notifications)
        .leftJoin(tickets, eq(tickets.id, notifications.ticketId))
        .where(eq(notifications.userId, me))
        .orderBy(desc(notifications.id))
        .limit(50);
      return notificationList.parse({ unread: unread?.n ?? 0, items });
    },
  );

  app.post(
    '/notifications/read',
    { config: { access: 'ticket.readAll' }, schema: { response: { 204: z.null() } } },
    async (req, reply) => {
      await app.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(unreadOf(requireSession(req).user.id));
      return reply.code(204).send(null);
    },
  );
};
