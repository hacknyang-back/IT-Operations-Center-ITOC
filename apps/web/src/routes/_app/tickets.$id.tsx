import {
  accessCodeResponse,
  id as idSchema,
  IDENTITY_METHODS,
  MAX_ATTACHMENTS,
  TICKET_PRIORITIES,
  type TicketDetail,
} from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import {
  Clock,
  History as HistoryIcon,
  Info,
  Laptop,
  Lightbulb,
  MessagesSquare,
  Paperclip,
  ShieldCheck,
  Trash2,
  UserRound,
  Wrench,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AccessCode } from '@/components/access-code';
import { AddressLink } from '@/components/address-link';
import { Dialog } from '@/components/dialog';
import { FailedFiles, FileField } from '@/components/file-field';
import { Field, FormError } from '@/components/form';
import { Facts, NAME, Panel } from '@/components/panel';
import { type Option, SearchSelect } from '@/components/search-select';
import { StaleNotice } from '@/components/stale-notice';
import { Due, PriorityBadge, StatusBadge, Time, type Transition } from '@/components/ticket-bits';
import { apiSend, isGone, isSessionError } from '@/lib/api';
import { uploadFiles } from '@/lib/files';
import {
  formatBytes,
  formatDateTime,
  formatMinutes,
  fromSeoulInput,
  toSeoulInput,
} from '@/lib/format';
import { categoryLabel } from '@/lib/labels';
import { searchAssets } from '@/lib/ledger';
import {
  agentsQuery,
  categoriesQuery,
  searchPeople,
  similarQuery,
  ticketQuery,
} from '@/lib/tickets';

export const Route = createFileRoute('/_app/tickets/$id')({
  params: {
    parse: ({ id }) => ({ id: idSchema.safeParse(id).data ?? 0 }),
    stringify: ({ id }) => ({ id: String(id) }),
  },
  beforeLoad: ({ params }) => {
    if (!params.id) throw notFound();
  },
  component: TicketPage,
});

function TicketPage() {
  const { id } = Route.useParams();
  const { data, error } = useQuery(ticketQuery(id));
  return (
    <>
      <FormError error={error} />
      {/* 더 볼 수 없게 된 요청이면 앞서 받은 내용도 치운다. */}
      {data && !isGone(error) && <Detail key={id} ticket={data} />}
    </>
  );
}

const closed = (ticket: TicketDetail) => ['CLOSED', 'CANCELED'].includes(ticket.status);

function Detail({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const { t: te } = useTranslation('enums');
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <span translate="no">{ticket.ticketNo}</span>· {te(`kind.${ticket.kind}`)} ·{' '}
            {categoryLabel(ticket.categoryCode, ticket.categoryName)}
          </p>
          <h1 className="hn-h1" translate="no">
            {ticket.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <StatusBadge status={ticket.status} />
            <PriorityBadge priority={ticket.priority} />
            {ticket.isSensitive && <span className="hn-badge err">{t('sensitive')}</span>}
            {ticket.reopenCount > 0 && (
              <span className="hn-badge warn">{t('reopened', { count: ticket.reopenCount })}</span>
            )}
            {ticket.dueAt && (
              <span className="inline-flex flex-wrap items-center gap-1.5 text-fg-2">
                {t('col.due')} <Due ticket={ticket} />
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="hn-grid main-side">
        <div className="hn-grid">
          <Panel title={t('detail.description')} icon={Info}>
            <p className="whitespace-pre-wrap break-words">
              {ticket.description ? (
                <span translate="no">{ticket.description}</span>
              ) : (
                <span className="text-fg-2">{t('detail.noDescription')}</span>
              )}
            </p>
            {ticket.resolutionSummary && (
              <div className="mt-4 border-t border-line pt-3">
                <h3 className="text-sm font-semibold">{t('detail.resolution')}</h3>
                <p className="mt-1 whitespace-pre-wrap break-words" translate="no">
                  {ticket.resolutionSummary}
                </p>
              </div>
            )}
          </Panel>
          <Conversation ticket={ticket} />
          <WorkLogs ticket={ticket} />
          <Events ticket={ticket} />
        </div>
        <div className="hn-grid">
          <Work ticket={ticket} />
          {ticket.requiresIdentityCheck && ticket.kind === 'REQUEST' && (
            <Identity ticket={ticket} />
          )}
          {ticket.kind === 'REQUEST' && <Requester ticket={ticket} />}
          <Assets ticket={ticket} />
          <Attachments ticket={ticket} />
          <Similar id={ticket.id} />
        </div>
      </div>
    </>
  );
}

// ── 처리: 배정·우선순위·상태 ──

const ACTION = {
  ASSIGNED: 'assign',
  IN_PROGRESS: 'start',
  ON_HOLD: 'hold',
  RESOLVED: 'resolve',
  CLOSED: 'close',
  CANCELED: 'cancel',
  NEW: 'assign',
} as const;
const actionOf = (ticket: TicketDetail, to: Transition['to']) =>
  to !== 'IN_PROGRESS' || ticket.status === 'ASSIGNED'
    ? ACTION[to]
    : ticket.status === 'RESOLVED'
      ? 'reopen'
      : 'resume';

function Work({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const { user } = Route.useRouteContext();
  const { data: agents = [] } = useQuery(agentsQuery);
  const { data: categories = [] } = useQuery(categoriesQuery);
  /** 사유를 묻는 중인 상태 변경과, 창을 열 때 본 version */
  const [asking, setAsking] = useState<(Transition & { version: number }) | null>(null);
  const url = `/api/tickets/${ticket.id}`;
  const version = asking?.version ?? ticket.version;

  const change = useMutation({
    mutationFn: ({ path = '', ...body }: { path?: string } & Record<string, unknown>) =>
      apiSend(path ? 'POST' : 'PATCH', url + path, { ...body, version }),
    onSuccess: () => setAsking(null),
  });
  const ask = (action: Transition) => {
    change.reset();
    setAsking({ ...action, version: ticket.version });
  };
  const assign = (assigneeId: number) => change.mutate({ path: '/assignee', assigneeId });
  const assignable = !closed(ticket) && ticket.status !== 'RESOLVED';
  const actions = ticket.transitions.filter((x) => x.to !== 'ASSIGNED');

  return (
    <Panel title={t('work.title')} icon={Wrench}>
      <div className="grid gap-3">
        <Field label={t('work.assignee')}>
          {(control) => (
            <div className="flex gap-2">
              <select
                {...control}
                className="hn-input"
                disabled={!assignable || change.isPending}
                value={ticket.assigneeId ?? ''}
                onChange={(e) => assign(Number(e.currentTarget.value))}
              >
                {ticket.assigneeId === null && <option value="">{t('work.pick')}</option>}
                {/* 비활성 계정이라 목록에 없는 담당자도 이름은 보여 준다. */}
                {ticket.assigneeId !== null && !agents.some((a) => a.id === ticket.assigneeId) && (
                  <option value={ticket.assigneeId} translate="no">
                    {ticket.assigneeName}
                  </option>
                )}
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {t('work.openCount', { name: a.name, count: a.openCount })}
                  </option>
                ))}
              </select>
              {assignable && ticket.assigneeId !== user.id && (
                <button
                  type="button"
                  className="hn-btn"
                  disabled={change.isPending}
                  onClick={() => assign(user.id)}
                >
                  {t('work.take')}
                </button>
              )}
            </div>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-2">
          <Field label={t('col.priority')}>
            {(control) => (
              <select
                {...control}
                className="hn-input"
                disabled={closed(ticket) || change.isPending}
                value={ticket.priority}
                onChange={(e) => change.mutate({ priority: e.currentTarget.value })}
              >
                {TICKET_PRIORITIES.map((p) => (
                  <option key={p} value={p}>
                    {t(`priority.${p}`, { ns: 'enums' })}
                  </option>
                ))}
              </select>
            )}
          </Field>
          <Field label={t('col.category')}>
            {(control) => (
              <select
                {...control}
                className="hn-input"
                disabled={closed(ticket) || change.isPending}
                value={ticket.categoryId}
                onChange={(e) => change.mutate({ categoryId: Number(e.currentTarget.value) })}
              >
                {categories
                  .filter((c) => c.kind === ticket.kind)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {categoryLabel(c.code, c.name)}
                    </option>
                  ))}
              </select>
            )}
          </Field>
        </div>
        {actions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {actions.map((action) => (
              <button
                key={action.to}
                type="button"
                className={`hn-btn ${action.to === 'CANCELED' ? 'danger' : action.to === 'ON_HOLD' || ticket.status === 'RESOLVED' ? '' : 'primary'}`}
                disabled={change.isPending}
                onClick={() =>
                  action.requires || action.to === 'CANCELED'
                    ? ask(action)
                    : change.mutate({ path: '/transitions', to: action.to })
                }
              >
                {t(`work.${actionOf(ticket, action.to)}`)}
              </button>
            ))}
          </div>
        )}
        {ticket.status === 'RESOLVED' && ticket.kind === 'REQUEST' && (
          <p className="text-sm text-fg-2">{t('work.waiting')}</p>
        )}
        {closed(ticket) && <p className="text-sm text-fg-2">{t('work.noActions')}</p>}
        {!asking && <FormError error={change.error} />}
      </div>
      <Dialog
        open={asking !== null}
        title={asking ? t(`work.${actionOf(ticket, asking.to)}`) : ''}
        onClose={() => setAsking(null)}
      >
        {asking && (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(new FormData(e.currentTarget).get('text'));
              change.mutate({
                path: '/transitions',
                to: asking.to,
                [asking.requires === 'resolution' ? 'resolution' : 'reason']: value,
              });
            }}
          >
            <Field
              label={asking.requires === 'resolution' ? t('detail.resolution') : t('work.reason')}
              required={asking.requires !== null}
              hint={
                ticket.kind === 'INTERNAL'
                  ? undefined
                  : asking.requires === 'resolution'
                    ? t('work.resolutionHint')
                    : t('work.reasonVisible')
              }
            >
              {(control) => (
                <textarea
                  {...control}
                  name="text"
                  rows={4}
                  maxLength={asking.requires === 'resolution' ? 10_000 : 2000}
                  required={asking.requires !== null}
                  className="hn-input"
                />
              )}
            </Field>
            <FormError error={change.error} />
            {asking.version !== ticket.version && !change.isPending && (
              <StaleNotice
                action={t('stale.continue', { ns: 'common' })}
                onRefresh={() => ask(asking)}
              >
                <StatusBadge status={ticket.status} />
                <span translate="no">{ticket.assigneeName}</span>
              </StaleNotice>
            )}
            <button
              type="submit"
              className={`hn-btn ${asking.to === 'CANCELED' ? 'danger' : 'primary'}`}
              disabled={change.isPending}
            >
              {t(`work.${actionOf(ticket, asking.to)}`)}
            </button>
          </form>
        )}
      </Dialog>
    </Panel>
  );
}

// ── 본인 확인 ──

function Identity({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const save = useMutation({
    mutationFn: (method: string) =>
      apiSend('POST', `/api/tickets/${ticket.id}/identity`, { method, version: ticket.version }),
  });
  return (
    <Panel title={t('identity.title')} icon={ShieldCheck}>
      {ticket.identityMethod && ticket.identityVerifiedAt ? (
        <p className="text-sm">
          <Trans
            t={t}
            i18nKey="identity.done"
            values={{
              name: ticket.identityVerifiedByName,
              method: t(`identityMethod.${ticket.identityMethod}`, { ns: 'enums' }),
              date: formatDateTime(ticket.identityVerifiedAt),
            }}
            components={NAME}
          />
        </p>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate(String(new FormData(e.currentTarget).get('method')));
          }}
        >
          <p className="hn-guard warn text-sm">{t('identity.required')}</p>
          <Facts
            items={[
              [
                t('detail.recordPhone'),
                ticket.requesterPhone && (
                  <b key="p" translate="no">
                    {ticket.requesterPhone}
                  </b>
                ),
              ],
            ]}
          />
          {!closed(ticket) && (
            <>
              <Field label={t('identity.method')}>
                {(control) => (
                  <select {...control} name="method" className="hn-input">
                    {IDENTITY_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {t(`identityMethod.${m}`, { ns: 'enums' })}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <FormError error={save.error} />
              <button type="submit" className="hn-btn" disabled={save.isPending}>
                {t('identity.save')}
              </button>
            </>
          )}
        </form>
      )}
    </Panel>
  );
}

// ── 요청자 ──

const name = (value: string | null) => value && <span translate="no">{value}</span>;

function Requester({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const [employee, setEmployee] = useState<Option | null>(null);
  /** 재발급 창을 열 때 본 version */
  const [reissuing, setReissuing] = useState<number | null>(null);
  const url = `/api/tickets/${ticket.id}`;
  const link = useMutation({
    mutationFn: (employeeId: number) =>
      apiSend('POST', `${url}/requester`, { employeeId, version: ticket.version }),
    onSuccess: () => setEmployee(null),
  });
  const reissue = useMutation({
    mutationFn: () =>
      apiSend('POST', `${url}/access-code`, { version: reissuing }, accessCodeResponse),
  });
  const channel = ticket.channel && t(`channel.${ticket.channel}`, { ns: 'enums' });
  const revoked =
    ticket.events.findLast((e) => e.type === 'ACCESS_CODE')?.toValue === 'REVOKED' &&
    !closed(ticket);
  return (
    <Panel title={t('detail.requester')} icon={UserRound}>
      <div className="grid gap-3">
        <Facts
          items={[
            [t('detail.requester'), name(ticket.requesterName)],
            [t('detail.employeeNo'), name(ticket.requesterEmployeeNo)],
            [t('detail.department'), name(ticket.departmentName)],
            [t('detail.recordPhone'), name(ticket.requesterPhone)],
            [t('detail.contactPhone'), name(ticket.contactPhone)],
            [t('detail.location'), name(ticket.locationText)],
            [
              t('detail.channel'),
              ticket.createdByName ? (
                <Trans
                  key="ch"
                  t={t}
                  i18nKey="detail.registeredBy"
                  values={{ channel, name: ticket.createdByName }}
                  components={NAME}
                />
              ) : (
                channel
              ),
            ],
            [t('detail.clientIp'), name(ticket.clientIp)],
            [t('detail.created'), <Time key="c" value={ticket.createdAt} />],
          ]}
        />
        <p className="text-xs text-fg-2">{t('detail.notAuth')}</p>
        {ticket.requesterId === null && !closed(ticket) && (
          <div className="hn-guard warn grid">
            <p className="text-sm">{t('detail.unlinked')}</p>
            <SearchSelect
              label={t('new.employee')}
              hint={t('new.employeeHint')}
              value={employee}
              onChange={setEmployee}
              queryKey={['people']}
              search={searchPeople}
            />
            <FormError error={link.error} />
            <button
              type="button"
              className="hn-btn"
              disabled={!employee || link.isPending}
              onClick={() => employee && link.mutate(employee.id)}
            >
              {t('detail.link')}
            </button>
          </div>
        )}
        {revoked && <p className="hn-guard warn text-sm">{t('detail.codeRevoked')}</p>}
        <button
          type="button"
          className="hn-btn sm justify-self-start"
          onClick={() => setReissuing(ticket.version)}
        >
          {t('detail.reissue')}
        </button>
      </div>
      <Dialog
        open={reissuing !== null}
        title={t('detail.reissue')}
        onClose={() => {
          setReissuing(null);
          reissue.reset();
        }}
      >
        {reissue.data ? (
          <AccessCode ticketNo={ticket.ticketNo} code={reissue.data.accessCode} />
        ) : (
          <div className="grid gap-4">
            <p>{t('detail.reissueConfirm')}</p>
            <FormError error={reissue.error} />
            {reissuing !== ticket.version && !reissue.isPending && (
              <StaleNotice
                action={t('stale.continue', { ns: 'common' })}
                onRefresh={() => {
                  reissue.reset();
                  setReissuing(ticket.version);
                }}
              />
            )}
            <button
              type="button"
              className="hn-btn danger justify-self-start"
              disabled={reissue.isPending}
              onClick={() => reissue.mutate()}
            >
              {t('detail.reissue')}
            </button>
          </div>
        )}
      </Dialog>
    </Panel>
  );
}

// ── 장비와 IP ──

function Assets({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const { t: te } = useTranslation('enums');
  const unlink = useMutation({
    mutationFn: (assetId: number) =>
      apiSend('DELETE', `/api/tickets/${ticket.id}/assets/${assetId}`),
  });
  const link = useMutation({
    mutationFn: (assetId: number) => apiSend('PUT', `/api/tickets/${ticket.id}/assets/${assetId}`),
  });
  return (
    <Panel title={t('assets.title')} icon={Laptop}>
      <div className="grid gap-4">
        {ticket.assets.length === 0 && <p className="text-sm text-fg-2">{t('assets.empty')}</p>}
        {ticket.assets.map((a) => (
          <article key={a.id} className="grid gap-2 border-b border-line pb-3 last:border-0">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">
                  <Link to="/assets/$id" params={{ id: a.id }} className="text-fg" translate="no">
                    {a.assetTag}
                  </Link>
                </h3>
                <p className="text-sm text-fg-2">
                  {te(`assetType.${a.type}`)} · {te(`assetStatus.${a.status}`)} ·{' '}
                  <span translate="no">
                    {a.manufacturer} {a.model}
                  </span>
                </p>
              </div>
              {!closed(ticket) && (
                <button
                  type="button"
                  className="hn-btn ghost icon sm"
                  aria-label={t('assets.unlink', { tag: a.assetTag })}
                  disabled={unlink.isPending}
                  onClick={() => unlink.mutate(a.id)}
                >
                  <Trash2 className="hn-i sm" />
                </button>
              )}
            </div>
            <Facts
              items={[
                [t('assets.user'), name(a.userName)],
                [t('assets.location'), name(a.location)],
                [
                  t('assets.ips'),
                  a.ips.length === 0
                    ? t('assets.noIp')
                    : a.ips.map((ip) => (
                        <span key={ip.id} className="block" translate="no">
                          <AddressLink ip={ip} />{' '}
                          <span className="text-fg-2">
                            {ip.subnetName} ({ip.subnetCidr})
                            {ip.vlanNo !== null && ` · VLAN ${ip.vlanNo} ${ip.vlanName}`}
                          </span>
                        </span>
                      )),
                ],
              ]}
            />
            {a.history.length > 0 && (
              <details className="text-sm">
                <summary className="cursor-pointer font-semibold">
                  {t('assets.history')} ({a.history.length})
                </summary>
                <ul className="m-0 mt-2 grid list-none gap-1.5 p-0">
                  {a.history.map((h) => (
                    <li key={h.id} className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={h.status} />
                      <TicketLink id={h.id}>{h.title}</TicketLink>
                      <Time value={h.createdAt} />
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </article>
        ))}
        {!closed(ticket) && (
          <SearchSelect
            label={t('assets.link')}
            hint={t('assets.linkHint')}
            value={null}
            onChange={(option) => option && link.mutate(option.id)}
            queryKey={['asset-search']}
            search={searchAssets}
          />
        )}
        <FormError error={link.error ?? unlink.error} />
        {ticket.assets.some((a) => a.ips.length > 0) && (
          <p className="text-xs text-fg-2">{t('assets.ledgerNote')}</p>
        )}
      </div>
    </Panel>
  );
}

const TicketLink = ({ id, children }: { id: number; children: ReactNode }) => (
  <Link to="/tickets/$id" params={{ id }} className="min-w-0 text-brand-text" translate="no">
    {children}
  </Link>
);

// ── 대화 ──

function Conversation({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const [body, setBody] = useState('');
  const [isInternal, setInternal] = useState(ticket.kind === 'INTERNAL');
  const send = useMutation({
    mutationFn: () => apiSend('POST', `/api/tickets/${ticket.id}/comments`, { body, isInternal }),
    onSuccess: () => setBody(''),
  });
  return (
    <Panel title={t('conversation.title')} icon={MessagesSquare}>
      {ticket.comments.length === 0 && (
        <p className="text-sm text-fg-2">{t('conversation.empty')}</p>
      )}
      <ol className="m-0 grid list-none gap-3 p-0">
        {ticket.comments.map((c) => (
          <li
            key={c.id}
            className={`rounded-md border p-3 ${c.isInternal ? 'border-dashed border-line-strong bg-muted' : 'border-line bg-surface'}`}
          >
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-2">
              <b translate="no">{c.authorName}</b>
              {c.byRequester && <span className="hn-badge">{t('conversation.requester')}</span>}
              {c.isInternal && <span className="hn-badge">{t('conversation.internal')}</span>}
              <Time value={c.createdAt} />
            </p>
            <p className="mt-1 whitespace-pre-wrap break-words" translate="no">
              {c.body}
            </p>
          </li>
        ))}
      </ol>
      {!closed(ticket) && (
        <form
          className="mt-4 grid gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            send.mutate();
          }}
        >
          <Field label={t('conversation.body')}>
            {(control) => (
              <textarea
                {...control}
                className="hn-input"
                rows={3}
                maxLength={10_000}
                required
                value={body}
                onChange={(e) => setBody(e.currentTarget.value)}
              />
            )}
          </Field>
          <FormError error={send.error} />
          <div className="flex flex-wrap items-center gap-3">
            {ticket.kind === 'REQUEST' && (
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-brand"
                  checked={isInternal}
                  onChange={(e) => setInternal(e.currentTarget.checked)}
                />
                {t('conversation.internal')}
                <span className="text-xs text-fg-2">{t('conversation.internalHint')}</span>
              </label>
            )}
            <span className="flex-1" />
            <button type="submit" className="hn-btn primary" disabled={send.isPending}>
              {t('conversation.send')}
            </button>
          </div>
        </form>
      )}
    </Panel>
  );
}

// ── 작업 시간 ──

function WorkLogs({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const { user } = Route.useRouteContext();
  /** 작성 양식을 연 시각. 끝난 시각의 기본값으로 쓴다. */
  const [opened, setOpened] = useState<Date | null>(null);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const save = useMutation({
    mutationFn: async (body: { startedAt: Date; endedAt: Date; activity: string }) => {
      const url = `/api/tickets/${ticket.id}`;
      const { id } = await apiSend('POST', `${url}/work-logs`, body, z.object({ id: z.int() }));
      return uploadFiles(`${url}/attachments?workLogId=${id}`, files);
    },
    onSuccess: () => {
      setOpened(null);
      setFiles([]);
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => apiSend('DELETE', `/api/work-logs/${id}`),
    onSuccess: () => setDeleting(null),
  });
  const total = ticket.workLogs.reduce((sum, w) => sum + w.minutes, 0);
  return (
    <Panel
      title={t('worklog.title')}
      icon={Clock}
      meta={total > 0 && t('worklog.total', { time: formatMinutes(total) })}
    >
      {ticket.workLogs.length === 0 && <p className="text-sm text-fg-2">{t('worklog.empty')}</p>}
      <ul className="m-0 grid list-none gap-2 p-0">
        {ticket.workLogs.map((w) => (
          <li key={w.id} className="flex items-start gap-3 border-b border-line pb-2 text-sm">
            <div className="min-w-0 flex-1">
              <p className="break-words" translate="no">
                {w.activity}
              </p>
              <p className="text-xs text-fg-2">
                <span translate="no">{w.agentName}</span> · <Time value={w.startedAt} /> ·{' '}
                {formatMinutes(w.minutes)}
              </p>
            </div>
            {w.agentId === user.id && !closed(ticket) && (
              <button
                type="button"
                className="hn-btn ghost icon sm"
                aria-label={t('worklog.delete', { name: w.agentName })}
                onClick={() => setDeleting(w.id)}
              >
                <Trash2 className="hn-i sm" />
              </button>
            )}
          </li>
        ))}
      </ul>
      {save.data && <FailedFiles files={save.data} />}
      {!closed(ticket) && ticket.status !== 'NEW' && !opened && (
        <button
          type="button"
          className="hn-btn mt-3"
          onClick={() => {
            save.reset();
            setOpened(new Date());
          }}
        >
          {t('worklog.add')}
        </button>
      )}
      {opened && (
        <form
          className="mt-3 grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            save.mutate({
              startedAt: fromSeoulInput(String(form.get('startedAt'))),
              endedAt: fromSeoulInput(String(form.get('endedAt'))),
              activity: String(form.get('activity')),
            });
          }}
        >
          <div className="hn-grid c2">
            <Field
              label={t('worklog.start')}
              name="startedAt"
              type="datetime-local"
              defaultValue={toSeoulInput(new Date(opened.getTime() - 30 * 60_000))}
              required
            />
            <Field
              label={t('worklog.end')}
              name="endedAt"
              type="datetime-local"
              defaultValue={toSeoulInput(opened)}
              required
            />
          </div>
          <Field label={t('worklog.activity')} required>
            {(control) => (
              <textarea
                {...control}
                name="activity"
                rows={2}
                maxLength={2000}
                required
                className="hn-input"
              />
            )}
          </Field>
          <FileField label={t('worklog.files')} files={files} onChange={setFiles} />
          <FormError error={save.error} />
          <div className="flex gap-2">
            <button type="submit" className="hn-btn primary" disabled={save.isPending}>
              {t('worklog.save')}
            </button>
            <button type="button" className="hn-btn ghost" onClick={() => setOpened(null)}>
              {t('cancel', { ns: 'common' })}
            </button>
          </div>
        </form>
      )}
      <Dialog open={deleting !== null} title={t('worklog.title')} onClose={() => setDeleting(null)}>
        <div className="grid gap-4">
          <p>{t('worklog.deleteConfirm')}</p>
          <FormError error={remove.error} />
          <button
            type="button"
            className="hn-btn danger justify-self-start"
            disabled={remove.isPending}
            onClick={() => deleting !== null && remove.mutate(deleting)}
          >
            {t('confirm', { ns: 'common' })}
          </button>
        </div>
      </Dialog>
    </Panel>
  );
}

// ── 첨부·비슷한 사례·이력 ──

function Attachments({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const failed = await uploadFiles(`/api/tickets/${ticket.id}/attachments`, files);
      // 다른 탭에서 다시 로그인했으면 실패로 끝내 세션을 새로 맞춘다. 다시 고르면 올라간다.
      const session = failed.find((f) => isSessionError(f.error));
      if (session) throw session.error;
      return failed;
    },
  });
  return (
    <Panel title={t('attachments.title')} icon={Paperclip}>
      <div className="grid gap-3">
        {ticket.attachments.length === 0 && (
          <p className="text-sm text-fg-2">{t('attachments.empty')}</p>
        )}
        {ticket.attachments.map((a) => (
          <div key={a.id} className="text-sm">
            <a href={`/api/attachments/${a.id}`} className="break-all text-brand-text">
              <span translate="no">{a.originalName}</span>
            </a>{' '}
            <span className="text-xs text-fg-2">
              {formatBytes(a.sizeBytes)} · <span translate="no">{a.uploaderName}</span>
            </span>{' '}
            {a.workLogId !== null && <span className="hn-badge">{t('attachments.evidence')}</span>}
          </div>
        ))}
        {!closed(ticket) && ticket.attachments.length < MAX_ATTACHMENTS && (
          <FileField
            label={upload.isPending ? t('attachments.uploading') : t('attachments.add')}
            files={[]}
            onChange={(files) => upload.mutate(files)}
          />
        )}
        {upload.data && <FailedFiles files={upload.data} />}
        <FormError error={upload.error} />
      </div>
    </Panel>
  );
}

function Similar({ id }: { id: number }) {
  const { t } = useTranslation('tickets');
  const { data, error } = useQuery(similarQuery(id));
  return (
    <Panel title={t('similar.title')} icon={Lightbulb}>
      <p className="text-xs text-fg-2">{t('similar.hint')}</p>
      <FormError error={error} />
      {data?.length === 0 && <p className="mt-2 text-sm">{t('similar.empty')}</p>}
      <ul className="m-0 mt-2 grid list-none gap-2 p-0 text-sm">
        {data?.map((s) => (
          <li key={s.id}>
            <TicketLink id={s.id}>{s.title}</TicketLink>
            <p className="break-words text-fg-2" translate="no">
              {s.resolutionSummary}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Events({ ticket }: { ticket: TicketDetail }) {
  const { t } = useTranslation('tickets');
  const { t: te } = useTranslation('enums');
  type Event = TicketDetail['events'][number];
  /** 상태·우선순위·분류·확인 방법은 번역하고, 이름·번호·파일명은 그대로 보여 준다. */
  const show = (type: Event['type'], value: string | null) => {
    if (value === null) return null;
    if (type === 'STATUS' || type === 'REOPEN' || type === 'CREATED')
      return te(`status.${value}` as 'status.NEW');
    if (type === 'PRIORITY') return te(`priority.${value}` as 'priority.P1');
    if (type === 'CATEGORY') return categoryLabel(value, value);
    if (type === 'IDENTITY') return te(`identityMethod.${value}` as 'identityMethod.CALLBACK');
    if (type === 'ACCESS_CODE') return null;
    return <span translate="no">{value}</span>;
  };
  return (
    <Panel title={t('events.title')} icon={HistoryIcon}>
      <ol className="m-0 grid list-none gap-2 p-0 text-sm">
        {ticket.events.map((e) => {
          const from = show(e.type, e.fromValue);
          const to = show(e.type, e.toValue);
          return (
            <li key={e.id} className="flex flex-wrap gap-x-2 gap-y-0.5">
              <Time value={e.createdAt} />
              <b>{e.toValue === 'REVOKED' ? t('event.CODE_REVOKED') : t(`event.${e.type}`)}</b>
              <span>
                {from}
                {from && to && ' → '}
                {to}
              </span>
              <span className="text-fg-2">
                {e.actorName ? (
                  <span translate="no">{e.actorName}</span>
                ) : e.byRequester ? (
                  t('events.requester')
                ) : (
                  t('events.system')
                )}
              </span>
              {e.reason && (
                <span className="w-full break-words pl-4 text-fg-2" translate="no">
                  {e.reason}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
