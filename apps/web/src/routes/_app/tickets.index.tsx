import {
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketCounts,
  type TicketFilter,
  ticketFilter,
  ticketListQuery,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Check, X } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect, useRowKeys } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { Pager } from '@/components/pager';
import { Due, PriorityBadge, StatusBadge, Time, Unread } from '@/components/ticket-bits';
import { categoryLabel } from '@/lib/labels';
import {
  agentsQuery,
  categoriesQuery,
  departmentsQuery,
  ticketCountsQuery,
  ticketsQuery,
} from '@/lib/tickets';

export const Route = createFileRoute('/_app/tickets/')({
  validateSearch: ticketListQuery,
  component: Inbox,
});

/** 누르면 바로 그 목록이 되는 숫자 카드. 나머지 조건은 그대로 두고 상태만 바꾼다. */
const CARDS = [
  ['all', undefined],
  ['NEW', 'NEW'],
  ['WORKING', 'WORKING'],
  ['RESOLVED', 'RESOLVED'],
  ['CLOSED', 'CLOSED'],
] as const satisfies readonly (readonly [keyof TicketCounts, TicketFilter['status']])[];

/** 자주 쓰는 조건. 카드나 선택 상자와 함께 켜고 끌 수 있다. */
const TOGGLES = [
  ['mine', { assignee: 'me' }],
  ['open', { status: 'OPEN' }],
  ['overdue', { overdue: true }],
  ['unlinked', { unlinked: true }],
] as const satisfies readonly (readonly [string, TicketFilter])[];

/** 위의 선택 상자로 바꿀 수 없는 조건. 대시보드에서 넘어왔을 때 무엇이 걸려 있는지 보여 준다. */
const EXTRA = [
  'requester',
  'assetId',
  'reopened',
  'createdFrom',
  'createdTo',
  'resolvedFrom',
  'resolvedTo',
  'workedFrom',
  'workedTo',
  'workedBy',
] as const satisfies readonly (keyof TicketFilter)[];

function Inbox() {
  const { t } = useTranslation('tickets');
  const { t: te } = useTranslation('enums');
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const list = useQuery(ticketsQuery(search));
  const counts = useQuery(ticketCountsQuery(ticketFilter.parse(search)));
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: agents = [] } = useQuery(agentsQuery);
  const { data: departments = [] } = useQuery(departmentsQuery);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowKeys(body);

  const { page, pageSize, sort, ...filter } = search;
  const set = (change: TicketFilter) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });
  const extras = EXTRA.filter((key) => filter[key] !== undefined);
  const filtered = Object.values(filter).some((v) => v !== undefined);

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('inbox')}</h1>
          <p className="hn-lead hidden md:block">{t('keyboard')}</p>
        </div>
        <Link to="/tickets/new" className="hn-btn primary">
          {t('new.title')}
        </Link>
      </div>
      <nav className="itoc-cards mb-3" aria-label={t('card.label')}>
        {CARDS.map(([key, status]) => (
          <Link
            key={key}
            to="/tickets"
            search={{ ...search, status, page: 1 }}
            replace
            className="itoc-card"
            activeOptions={{ exact: true }}
            aria-current={filter.status === status ? 'true' : undefined}
          >
            <span>{t(`card.${key}`)}</span>
            <b className="tabular-nums">{counts.data?.[key].toLocaleString() ?? '–'}</b>
          </Link>
        ))}
      </nav>
      <div
        className="mb-3 flex flex-wrap items-center gap-2"
        role="group"
        aria-label={t('view.label')}
      >
        {TOGGLES.map(([key, condition]) => {
          const [name, value] = Object.entries(condition)[0] ?? [];
          const on = filter[name as keyof TicketFilter] === value;
          return (
            <button
              key={key}
              type="button"
              className="hn-btn sm itoc-toggle"
              aria-pressed={on}
              onClick={() => set(on ? { [name as string]: undefined } : condition)}
            >
              {on && <Check className="hn-i sm" aria-hidden />}
              {t(`view.${key}`)}
            </button>
          );
        })}
        {filtered && (
          <Link to="/tickets" search={{}} className="hn-btn ghost sm">
            <X className="hn-i sm" aria-hidden />
            {t('filter.reset')}
          </Link>
        )}
      </div>
      <div className="hn-panel">
        <form
          className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-4 xl:grid-cols-8"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            set({ q: q || undefined });
          }}
        >
          <Field
            // 빠른 보기로 조건이 바뀌면 입력칸도 맞춘다.
            key={filter.q ?? ''}
            label={t('search')}
            name="q"
            type="search"
            defaultValue={filter.q}
            placeholder={t('searchHint')}
            maxLength={100}
            className="col-span-2"
          />
          <FilterSelect
            label={t('filter.kind')}
            value={filter.kind}
            onChange={(v) => set({ kind: TICKET_KINDS.find((k) => k === v) })}
            options={TICKET_KINDS.map((k) => [k, te(`kind.${k}`)])}
          />
          <FilterSelect
            label={t('filter.status')}
            value={filter.status}
            onChange={(v) =>
              set({
                status: (['OPEN', 'WORKING', ...TICKET_STATUSES] as const).find((s) => s === v),
              })
            }
            options={[
              ['OPEN', t('filter.open')],
              ['WORKING', t('card.WORKING')],
              ...TICKET_STATUSES.map((s) => [s, te(`status.${s}`)] as const),
            ]}
          />
          <FilterSelect
            label={t('filter.priority')}
            value={filter.priority}
            onChange={(v) => set({ priority: TICKET_PRIORITIES.find((p) => p === v) })}
            options={TICKET_PRIORITIES.map((p) => [p, te(`priority.${p}`)])}
          />
          <FilterSelect
            label={t('filter.category')}
            value={filter.categoryId}
            onChange={(v) => set({ categoryId: v ? Number(v) : undefined })}
            options={categories.map((c) => [c.id, categoryLabel(c.code, c.name)])}
          />
          <FilterSelect
            label={t('filter.department')}
            value={filter.departmentId}
            onChange={(v) => set({ departmentId: v === 'none' ? v : v ? Number(v) : undefined })}
            options={[
              ['none', t('filter.noDepartment')],
              ...departments.map((d) => [d.id, d.name] as const),
            ]}
            isName
          />
          <FilterSelect
            label={t('filter.assignee')}
            value={filter.assignee}
            onChange={(v) =>
              set({ assignee: v === 'me' || v === 'none' ? v : v ? Number(v) : undefined })
            }
            options={[
              ['me', t('view.mine')],
              ['none', t('view.unassigned')],
              ...agents.map((a) => [a.id, a.name] as const),
            ]}
            isName
          />
        </form>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 text-sm">
          {extras.length > 0 && <span className="text-fg-2">{t('filter.active')}</span>}
          {extras.map((key) => (
            <span key={key} className="hn-badge">
              {t(`filterName.${key}`)}
              {filter[key] !== true && <span translate="no">: {String(filter[key])}</span>}
            </span>
          ))}
          <span className="flex-1" />
          <label className="flex items-center gap-2">
            {t('sort.label')}
            <select
              className="hn-input w-auto"
              value={sort}
              onChange={(e) =>
                void navigate({
                  search: {
                    ...search,
                    page: 1,
                    sort: ticketListQuery.shape.sort.parse(e.currentTarget.value),
                  },
                  replace: true,
                })
              }
            >
              {(['newest', 'oldest', 'due', 'priority'] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`sort.${s}`)}
                </option>
              ))}
            </select>
          </label>
        </div>
        <FormError error={list.error} />
        <div className="hn-table-wrap" aria-busy={list.isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('col.no')}</th>
                <th scope="col">{t('col.title')}</th>
                <th scope="col">{t('col.status')}</th>
                <th scope="col">{t('col.priority')}</th>
                <th scope="col">{t('col.category')}</th>
                <th scope="col">{t('col.requester')}</th>
                <th scope="col">{t('col.assignee')}</th>
                <th scope="col">{t('col.due')}</th>
                <th scope="col">{t('col.created')}</th>
              </tr>
            </thead>
            <tbody ref={body}>
              {list.data?.items.map((item) => (
                <tr key={item.id}>
                  <td className="whitespace-nowrap font-mono text-xs" translate="no">
                    {item.ticketNo}
                  </td>
                  <td className="min-w-56">
                    <Link
                      to="/tickets/$id"
                      params={{ id: item.id }}
                      className="font-semibold text-fg"
                      translate="no"
                      data-row-link
                    >
                      {item.title}
                    </Link>{' '}
                    <Unread count={item.unreadCount} />{' '}
                    {item.isSensitive && <span className="hn-badge err">{t('sensitive')}</span>}{' '}
                    {item.reopenCount > 0 && (
                      <span className="hn-badge warn">
                        {t('reopened', { count: item.reopenCount })}
                      </span>
                    )}
                  </td>
                  <td data-label={t('col.status')}>
                    <StatusBadge status={item.status} />
                  </td>
                  <td data-label={t('col.priority')}>
                    <PriorityBadge priority={item.priority} />
                  </td>
                  <td data-label={t('col.category')}>
                    {categoryLabel(item.categoryCode, item.categoryName)}
                  </td>
                  <td data-label={t('col.requester')}>
                    {item.requesterName === null ? (
                      te('kind.INTERNAL')
                    ) : (
                      <span translate="no">
                        {item.requesterName}
                        <span className="block text-xs text-fg-2">{item.departmentName}</span>
                      </span>
                    )}
                  </td>
                  <td data-label={t('col.assignee')}>
                    {item.assigneeName ? (
                      <span translate="no">{item.assigneeName}</span>
                    ) : (
                      <span className="text-fg-2">{t('unassigned')}</span>
                    )}
                  </td>
                  <td data-label={t('col.due')}>
                    <Due ticket={item} />
                  </td>
                  <td data-label={t('col.created')}>
                    <Time value={item.createdAt} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data?.items.length === 0 && <EmptyState>{t('empty')}</EmptyState>}
        {list.data && (
          <Pager
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPage={(next) => void navigate({ search: { ...search, page: next } })}
          />
        )}
      </div>
    </>
  );
}
