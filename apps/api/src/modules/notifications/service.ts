import { FEEDBACK_NOTIFICATIONS, type NOTIFICATION_TYPES } from '@itoc/shared';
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
  const detail = FEEDBACK_NOTIFICATIONS.find((t) => t === entry.type);
  await db.insert(notifications).values({
    userId: entry.to,
    ticketId: entry.ticket.id,
    // 1.1로 되돌려도 알림 화면이 열리도록, 새 종류는 detail에 적는다.
    type: detail ? 'COMMENT' : entry.type,
    detail,
    message: entry.ticket.title,
  });
}
