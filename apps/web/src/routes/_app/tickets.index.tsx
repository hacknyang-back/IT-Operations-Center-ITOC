import {
  TICKET_KINDS,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  type TicketFilter,
  ticketListQuery,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Field, FormError } from '@/components/form';
import { Pager } from '@/components/pager';
import { Due, PriorityBadge, StatusBadge, Time } from '@/components/ticket-bits';
import { categoryLabel } from '@/lib/labels';
import { agentsQuery, categoriesQuery, departmentsQuery, ticketsQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/tickets/')({
  validateSearch: ticketListQuery,
  component: Inbox,
});

const VIEWS = [
  ['unassigned', { status: 'OPEN', assignee: 'none', sort: 'oldest' }],
  ['mine', { status: 'OPEN', assignee: 'me', sort: 'due' }],
  ['overdue', { overdue: true, sort: 'due' }],
  ['open', { status: 'OPEN' }],
  ['unlinked', { status: 'OPEN', unlinked: true }],
  ['all', {}],
] as const satisfies readonly (readonly [string, object])[];

/** 위의 선택 상자로 바꿀 수 없는 조건. 대시보드에서 넘어왔을 때 무엇이 걸려 있는지 보여 준다. */
const EXTRA = [
  'requester',
  'assetId',
  'overdue',
  'reopened',
  'unlinked',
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
  const { data: categories = [] } = useQuery(categoriesQuery);
  const { data: agents = [] } = useQuery(agentsQuery);
  const { data: departments = [] } = useQuery(departmentsQuery);
  const body = useRef<HTMLTableSectionElement>(null);
  useRowKeys(body);

  const { page, pageSize, sort, ...filter } = search;
  const set = (change: TicketFilter) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });
  const extras = EXTRA.filter((key) => filter[key] !== undefined);
  const sameView = (view: object) => {
    const { sort: _, ...conditions } = { sort: undefined, ...view };
    return JSON.stringify(sorted(conditions)) === JSON.stringify(sorted(filter));
  };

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
      <nav className="hn-seg mb-3 max-w-full flex-wrap" aria-label={t('view.label')}>
        {VIEWS.map(([key, view]) => (
          <Link
            key={key}
            to="/tickets"
            search={view}
            activeOptions={{ exact: true }}
            aria-current={sameView(view) ? 'true' : undefined}
          >
            {t(`view.${key}`)}
          </Link>
        ))}
      </nav>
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
          <Select
            label={t('filter.kind')}
            value={filter.kind}
            onChange={(v) => set({ kind: TICKET_KINDS.find((k) => k === v) })}
            options={TICKET_KINDS.map((k) => [k, te(`kind.${k}`)])}
          />
          <Select
            label={t('filter.status')}
            value={filter.status}
            onChange={(v) =>
              set({ status: (['OPEN', ...TICKET_STATUSES] as const).find((s) => s === v) })
            }
            options={[
              ['OPEN', t('filter.open')],
              ...TICKET_STATUSES.map((s) => [s, te(`status.${s}`)] as const),
            ]}
          />
          <Select
            label={t('filter.priority')}
            value={filter.priority}
            onChange={(v) => set({ priority: TICKET_PRIORITIES.find((p) => p === v) })}
            options={TICKET_PRIORITIES.map((p) => [p, te(`priority.${p}`)])}
          />
          <Select
            label={t('filter.category')}
            value={filter.categoryId}
            onChange={(v) => set({ categoryId: v ? Number(v) : undefined })}
            options={categories.map((c) => [c.id, categoryLabel(c.code, c.name)])}
          />
          <Select
            label={t('filter.department')}
            value={filter.departmentId}
            onChange={(v) => set({ departmentId: v ? Number(v) : undefined })}
            options={departments.map((d) => [d.id, d.name])}
            isName
          />
          <Select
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
          {Object.keys(sorted(filter)).length > 0 && (
            <Link to="/tickets" search={{}} className="text-brand-text">
              {t('filter.reset')}
            </Link>
          )}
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
        {list.data?.items.length === 0 && (
          <div className="hn-empty">
            <img src="/brand/atlas-empty.svg" alt="" width="200" height="143" className="mx-auto" />
            <p className="text-fg-2">{t('empty')}</p>
          </div>
        )}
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

const sorted = (o: object) =>
  Object.fromEntries(
    Object.entries(o)
      .filter(([, v]) => v !== undefined)
      .toSorted(([a], [b]) => a.localeCompare(b)),
  );

function Select({
  label,
  value,
  options,
  onChange,
  isName = false,
}: {
  label: string;
  value: string | number | undefined;
  options: readonly (readonly [string | number, string])[];
  onChange: (value: string) => void;
  isName?: boolean;
}) {
  const { t } = useTranslation('tickets');
  return (
    <Field label={label}>
      {(control) => (
        <select
          {...control}
          className="hn-input"
          value={value ?? ''}
          onChange={(e) => onChange(e.currentTarget.value)}
        >
          <option value="">{t('filter.any')}</option>
          {options.map(([v, text]) => (
            <option key={v} value={v} translate={isName ? 'no' : undefined}>
              {text}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

/** J·K로 목록의 제목 링크 사이를 옮긴다. 입력 중이거나 조합 키를 누른 때는 건드리지 않는다. */
function useRowKeys(body: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const step = { j: 1, k: -1 }[e.key];
      if (!step || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest('input, textarea, select, dialog'))
        return;
      const links = [...(body.current?.querySelectorAll<HTMLElement>('[data-row-link]') ?? [])];
      const current = links.indexOf(document.activeElement as HTMLElement);
      links[Math.max(0, Math.min(links.length - 1, current + step))]?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [body]);
}
