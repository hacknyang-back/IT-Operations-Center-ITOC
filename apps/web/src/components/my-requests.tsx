import type { MyTicket } from '@itoc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { ClipboardList, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { dropDraft } from '@/lib/drafts';
import { cachedTickets, myTicketsQuery } from '@/lib/intake';
import { EmptyState } from './empty-state';
import { FormError } from './form';
import { Panel } from './panel';
import { StatusBadge, Time } from './ticket-bits';

/** 이 브라우저가 기억하는 요청. 서버가 쿠키로 확인한 것만 온다. */
export function MyRequests() {
  const { t } = useTranslation('portal');
  const { data, error } = useQuery(myTicketsQuery);
  const queryClient = useQueryClient();
  const forget = useMutation({
    mutationFn: (ticketNo: string) => apiSend('DELETE', `/api/intake/tickets/${ticketNo}`),
    onSuccess: (_, ticketNo) => {
      dropDraft(ticketNo);
      queryClient.removeQueries(cachedTickets);
    },
  });

  return (
    <Panel title={t('mine.title')} icon={ClipboardList} flush>
      <div className="px-4 empty:hidden">
        <FormError error={error ?? forget.error} />
      </div>
      {data?.length === 0 && <EmptyState>{t('mine.empty')}</EmptyState>}
      {data?.map((ticket) => (
        <Row
          key={ticket.ticketNo}
          ticket={ticket}
          onForget={() => forget.mutate(ticket.ticketNo)}
        />
      ))}
      <div className="hn-table-foot">
        <Link to="/lookup" className="hn-btn sm">
          {t('mine.lookup')}
        </Link>
      </div>
    </Panel>
  );
}

function Row({ ticket, onForget }: { ticket: MyTicket; onForget: () => void }) {
  const { t } = useTranslation('portal');
  return (
    <div className="hn-row">
      <div className="grow">
        <Link
          to="/requests/$ticketNo"
          params={{ ticketNo: ticket.ticketNo }}
          className="font-semibold text-fg"
          translate="no"
        >
          {ticket.title}
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-fg-2">
          <StatusBadge status={ticket.status} />
          {ticket.status === 'RESOLVED' && (
            <span className="hn-badge warn">{t('mine.confirm')}</span>
          )}
          {ticket.hasUpdate && <span className="hn-badge brand">{t('mine.new')}</span>}
          {!ticket.remembered && <span className="hn-badge">{t('mine.temporary')}</span>}
          <span translate="no">{ticket.ticketNo}</span>
          <Time value={ticket.createdAt} />
        </div>
      </div>
      <button
        type="button"
        className="hn-btn ghost icon sm"
        title={t('mine.forgetHint')}
        aria-label={t('mine.forget', { ticketNo: ticket.ticketNo })}
        onClick={onForget}
      >
        <X className="hn-i sm" />
      </button>
    </div>
  );
}
