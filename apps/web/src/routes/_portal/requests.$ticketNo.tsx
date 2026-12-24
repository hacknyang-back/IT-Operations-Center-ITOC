import type { RequesterTicket } from '@itoc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { Info, MessagesSquare, Route as RouteIcon } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AccessForm } from '@/components/access-form';
import { type ChatItem, Composer, Thread } from '@/components/chat';
import { Dialog } from '@/components/dialog';
import { Field, FormError } from '@/components/form';
import { Facts, Panel } from '@/components/panel';
import { Steps, Time } from '@/components/ticket-bits';
import { apiSend } from '@/lib/api';
import { dropDraft, portalDraft } from '@/lib/drafts';
import { formatDateTime } from '@/lib/format';
import { cachedTickets, myTicketQuery } from '@/lib/intake';
import { categoryLabel } from '@/lib/labels';

export const Route = createFileRoute('/_portal/requests/$ticketNo')({ component: RequestPage });

function RequestPage() {
  const { t } = useTranslation('portal');
  const { ticketNo } = Route.useParams();
  const { data, error } = useQuery(myTicketQuery(ticketNo));

  // 기억에 없는 요청은 있는지조차 알려주지 않고 확인코드를 묻는다.
  if (data === null) {
    return (
      <div className="mx-auto max-w-[480px]">
        <h1 className="hn-h1">{t('lookup.title')}</h1>
        <p className="hn-lead mb-4">{t('detail.needCode')}</p>
        <Panel title={t('mine.lookup')}>
          <AccessForm ticketNo={ticketNo} onOpened={() => undefined} />
        </Panel>
      </div>
    );
  }
  return (
    <>
      <FormError error={error} />
      {data && <Detail key={data.ticketNo} ticket={data} />}
    </>
  );
}

function Detail({ ticket }: { ticket: RequesterTicket }) {
  const { t } = useTranslation('portal');
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const url = `/api/intake/tickets/${ticket.ticketNo}`;
  const [asking, setAsking] = useState<'IN_PROGRESS' | 'CANCELED' | null>(null);
  const move = useMutation({
    mutationFn: (body: { to: 'IN_PROGRESS' | 'CLOSED' | 'CANCELED'; reason?: string }) =>
      apiSend('POST', `${url}/transitions`, { ...body, version: ticket.version }),
    onSuccess: () => setAsking(null),
  });
  const forget = useMutation({
    mutationFn: () => apiSend('DELETE', url),
    onSuccess: async () => {
      dropDraft(ticket.ticketNo);
      await navigate({ to: '/' });
      queryClient.removeQueries(cachedTickets);
    },
  });
  const allowed = (to: string) => ticket.transitions.some((x) => x.to === to);
  const open = !['CLOSED', 'CANCELED'].includes(ticket.status);

  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow" translate="no">
            {ticket.ticketNo}
          </p>
          <h1 className="hn-h1" translate="no">
            {ticket.title}
          </h1>
        </div>
        {allowed('CANCELED') && (
          <button type="button" className="hn-btn danger" onClick={() => setAsking('CANCELED')}>
            {t('detail.cancel')}
          </button>
        )}
      </div>
      <div className="hn-grid">
        <Panel title={t('detail.steps')} icon={RouteIcon}>
          <Steps status={ticket.status} label={t('detail.steps')} />
          {ticket.resolutionSummary && (
            <div className="mt-5">
              <h3 className="text-sm font-semibold">{t('detail.resolution')}</h3>
              <p className="mt-1 whitespace-pre-wrap break-words" translate="no">
                {ticket.resolutionSummary}
              </p>
            </div>
          )}
          {ticket.status === 'RESOLVED' && (
            <div className="hn-guard mt-4 flex-wrap items-center">
              <span className="min-w-0 flex-1">
                {t('detail.confirmHint')}
                {ticket.autoCloseAt && (
                  <span className="block text-sm text-fg-2">
                    {t('detail.autoClose', { time: formatDateTime(ticket.autoCloseAt) })}
                  </span>
                )}
              </span>
              <button
                type="button"
                className="hn-btn primary"
                disabled={move.isPending}
                onClick={() => move.mutate({ to: 'CLOSED' })}
              >
                {t('detail.confirm')}
              </button>
              <button type="button" className="hn-btn" onClick={() => setAsking('IN_PROGRESS')}>
                {t('detail.reopen')}
              </button>
            </div>
          )}
          {!asking && <FormError error={move.error} />}
        </Panel>

        <div className="hn-grid main-side">
          <div className="hn-grid">
            <Panel title={t('detail.history')} icon={MessagesSquare} flush>
              <History ticket={ticket} url={url} open={open} />
            </Panel>
          </div>
          <div className="hn-grid">
            <Panel title={t('detail.requester')} icon={Info}>
              <Facts
                items={[
                  [
                    t('detail.requester'),
                    <span key="r" translate="no">
                      {ticket.requesterName}
                    </span>,
                  ],
                  [t('category'), categoryLabel(ticket.categoryCode, ticket.categoryName)],
                  [
                    t('detail.assignee'),
                    ticket.assigneeName ? (
                      <span key="a" translate="no">
                        {ticket.assigneeName}
                      </span>
                    ) : (
                      t('detail.unassigned')
                    ),
                  ],
                  [t('detail.created'), <Time key="c" value={ticket.createdAt} />],
                  [t('detail.due'), open && ticket.dueAt && <Time key="d" value={ticket.dueAt} />],
                  [
                    t('detail.devices'),
                    ticket.assets.map((a) => (
                      <span key={a.id} className="block">
                        {t(`assetType.${a.type}`, { ns: 'enums' })}{' '}
                        <span translate="no">
                          {a.model} ({a.assetTag})
                        </span>
                      </span>
                    )),
                  ],
                ]}
              />
              {ticket.description && (
                <p className="mt-3 whitespace-pre-wrap break-words text-sm" translate="no">
                  {ticket.description}
                </p>
              )}
              {ticket.requiresIdentityCheck && open && (
                <p className="hn-guard warn mt-3 text-sm">{t('identityNotice')}</p>
              )}
            </Panel>
            <button
              type="button"
              className="hn-btn ghost sm justify-self-start"
              title={t('mine.forgetHint')}
              onClick={() => forget.mutate()}
            >
              {t('detail.forget')}
            </button>
            <FormError error={forget.error} />
          </div>
        </div>
      </div>

      <Dialog
        open={asking !== null}
        title={asking === 'CANCELED' ? t('detail.cancelTitle') : t('detail.reopenTitle')}
        onClose={() => setAsking(null)}
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (asking)
              move.mutate({
                to: asking,
                reason: String(new FormData(e.currentTarget).get('reason')),
              });
          }}
        >
          <Field
            label={asking === 'CANCELED' ? t('detail.cancelReason') : t('detail.reopenReason')}
            required={asking === 'IN_PROGRESS'}
          >
            {(control) => (
              <textarea
                {...control}
                name="reason"
                rows={3}
                maxLength={2000}
                required={asking === 'IN_PROGRESS'}
                className="hn-input"
              />
            )}
          </Field>
          <FormError error={move.error} />
          <button
            type="submit"
            className={`hn-btn ${asking === 'CANCELED' ? 'danger' : 'primary'}`}
            disabled={move.isPending}
          >
            {asking === 'CANCELED' ? t('detail.cancel') : t('detail.reopenTitle')}
          </button>
        </form>
      </Dialog>
    </>
  );
}

/** 상태 변화, 주고받은 말, 사진을 시간순으로 함께 보여 준다. */
function History({ ticket, url, open }: { ticket: RequesterTicket; url: string; open: boolean }) {
  const { t } = useTranslation('portal');
  const who = { REQUESTER: t('detail.me'), STAFF: t('detail.it'), SYSTEM: t('detail.system') };
  const items: ChatItem[] = [
    ...ticket.events.map((e) => ({
      key: `e${e.id}`,
      at: e.createdAt,
      side: 'note' as const,
      name: who[e.by],
      isName: false,
      text: e.reopened
        ? t('detail.eventReopened')
        : e.toStatus === 'NEW'
          ? t('detail.eventCreated')
          : t('detail.eventStatus', { status: t(`status.${e.toStatus}`, { ns: 'enums' }) }),
      body: e.reason,
    })),
    ...ticket.comments.map((c) => ({
      key: `c${c.id}`,
      at: c.createdAt,
      side: c.staffName === null ? ('right' as const) : ('left' as const),
      name: c.staffName ?? who.REQUESTER,
      isName: c.staffName !== null,
      body: c.body,
      remove: c.staffName === null && open ? `${url}/comments/${c.id}` : undefined,
    })),
    ...ticket.attachments.map((a) => ({
      key: `f${a.id}`,
      at: a.createdAt,
      side: a.byRequester ? ('right' as const) : ('left' as const),
      name: a.byRequester ? who.REQUESTER : who.STAFF,
      isName: false,
      file: {
        name: a.originalName,
        sizeBytes: a.sizeBytes,
        url: `/api/intake/attachments/${a.id}`,
      },
      remove: a.byRequester && open ? `${url}/attachments/${a.id}` : undefined,
    })),
  ].toSorted((a, b) => a.at.getTime() - b.at.getTime());
  return (
    <>
      <Thread items={items} label={t('detail.history')} empty="" />
      {open && (
        <div className="itoc-write">
          <Composer
            url={url}
            draftKey={portalDraft(ticket.ticketNo)}
            label={t('detail.reply')}
            hint={t('detail.replyHint')}
            submit={t('detail.replySend')}
            attached={ticket.attachments.length}
          />
        </div>
      )}
    </>
  );
}
