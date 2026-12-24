import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { notificationList, readNotificationsRequest } from '@itoc/shared';
import { and, count, desc, eq, isNull, lte, sql } from 'drizzle-orm';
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
          type: sql<string>`coalesce(${notifications.detail}, ${notifications.type})`,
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
    {
      config: { access: 'ticket.readAll' },
      schema: { body: readNotificationsRequest, response: { 204: z.null() } },
    },
    async (req, reply) => {
      await app.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            unreadOf(requireSession(req).user.id),
            'id' in req.body
              ? eq(notifications.id, req.body.id)
              : lte(notifications.id, req.body.upTo),
          ),
        );
      return reply.code(204).send(null);
    },
  );
};
