import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/empty-state';
import { FormError } from '@/components/form';
import { Time } from '@/components/ticket-bits';
import { apiSend } from '@/lib/api';
import { notificationsQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/notifications')({ component: Notifications });

function Notifications() {
  const { t } = useTranslation('tickets');
  const { data, error } = useQuery(notificationsQuery);
  const upTo = data?.items[0]?.id; // 목록은 최신순이다.
  const readAll = useMutation({
    mutationFn: () => apiSend('POST', '/api/notifications/read', { upTo }),
  });
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('notifications.title')}</h1>
        </div>
        <button
          type="button"
          className="hn-btn"
          disabled={!data?.unread || readAll.isPending}
          onClick={() => readAll.mutate()}
        >
          {t('notifications.readAll')}
        </button>
      </div>
      <FormError error={error ?? readAll.error} />
      <div className="hn-panel">
        {data?.items.length === 0 && <EmptyState>{t('notifications.empty')}</EmptyState>}
        {data?.items.map((n) => (
          <div key={n.id} className="hn-row">
            <span className={`hn-dot ${n.readAt ? 'invisible' : 'err'}`} aria-hidden />
            <div className="grow">
              <span className={n.readAt ? '' : 'font-semibold'}>{t(`notification.${n.type}`)}</span>{' '}
              {n.ticketId !== null && (
                <Link
                  to="/tickets/$id"
                  params={{ id: n.ticketId }}
                  className="text-brand-text"
                  translate="no"
                >
                  {n.ticketNo} {n.message}
                </Link>
              )}
            </div>
            <Time value={n.createdAt} />
          </div>
        ))}
      </div>
    </>
  );
}
