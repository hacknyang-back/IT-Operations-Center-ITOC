import type { NOTIFICATION_TYPES } from '@itoc/shared';
import type { Db } from '../../db/client.ts';
import { notifications } from '../../db/schema.ts';

/** 본인이 한 일은 본인에게 알리지 않는다. 변경과 같은 트랜잭션에서 부른다. */
export async function notify(
  db: Pick<Db, 'insert'>,
  entry: {
    to: number | null;
    actorId: number | null;
    type: (typeof NOTIFICATION_TYPES)[number];
    ticket: { id: number; title: string };
  },
) {
  if (entry.to === null || entry.to === entry.actorId) return;
  await db.insert(notifications).values({
    userId: entry.to,
    ticketId: entry.ticket.id,
    type: entry.type,
    message: entry.ticket.title,
  });
}
