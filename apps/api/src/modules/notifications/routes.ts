import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { notificationList, readNotificationsRequest } from '@itoc/shared';
import { and, count, desc, eq, isNull, lte, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { readSnapshot } from '../../db/client.ts';
import { notifications, tickets } from '../../db/schema.ts';
import { requireSession } from '../../plugins/auth.ts';
import { visibleTickets } from '../tickets/filter.ts';

export const notificationRoutes: FastifyPluginAsyncZod = async (app) => {
  const unreadOf = (userId: number) =>
    and(eq(notifications.userId, userId), isNull(notifications.readAt));

  app.get(
    '/notifications',
    { config: { access: 'ticket.readAll' }, schema: { response: { 200: notificationList } } },
    async (req) =>
      readSnapshot(app.db, async (tx) => {
        const { user } = requireSession(req);
        const visible = visibleTickets(user);
        // 더 볼 수 없게 된 민감 요청의 알림은 제목과 번호도 보이지 않게 뺀다.
        const shown = visible && or(isNull(notifications.ticketId), visible);
        const [unread] = await tx
          .select({ n: count() })
          .from(notifications)
          .leftJoin(tickets, eq(tickets.id, notifications.ticketId))
          .where(and(unreadOf(user.id), shown));
        const items = await tx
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
          .where(and(eq(notifications.userId, user.id), shown))
          .orderBy(desc(notifications.id))
          .limit(50);
        return notificationList.parse({ unread: unread?.n ?? 0, items });
      }),
  );

  app.post(
    '/notifications/read',
    {
      config: { access: 'ticket.readAll' },
      schema: { body: readNotificationsRequest, response: { 204: z.null() } },
    },
    async (req, reply) => {
      const { user } = requireSession(req);
      const visible = visibleTickets(user);
      // 재배정 뒤 사라진 알림은 개별·일괄 읽음 처리에서도 제외한다.
      const shown =
        visible &&
        or(
          isNull(notifications.ticketId),
          sql`EXISTS (SELECT 1 FROM ${tickets} WHERE ${tickets.id} = ${notifications.ticketId} AND ${visible})`,
        );
      await app.db
        .update(notifications)
        .set({ readAt: new Date() })
        .where(
          and(
            unreadOf(user.id),
            shown,
            'id' in req.body
              ? eq(notifications.id, req.body.id)
              : lte(notifications.id, req.body.upTo),
          ),
        );
      return reply.code(204).send(null);
    },
  );
};
