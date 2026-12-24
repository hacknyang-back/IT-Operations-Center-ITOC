import { feedbackQuery as searchSchema, isOpen, TICKET_KINDS } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { EmptyState } from '@/components/empty-state';
import { FeedbackItem } from '@/components/feedback';
import { FilterSelect } from '@/components/filters';
import { FormError } from '@/components/form';
import { Pager } from '@/components/pager';
import { StatusBadge } from '@/components/ticket-bits';
import { agentsQuery, feedbackQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/feedback')({
  validateSearch: searchSchema,
  component: FeedbackPage,
});

function FeedbackPage() {
  const { t } = useTranslation('feedback');
  const { t: tt } = useTranslation('tickets');
  const { t: te } = useTranslation('enums');
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, error } = useQuery(feedbackQuery(search));
  const { data: agents = [] } = useQuery(agentsQuery);
  const { answeredBy, answeredFrom, answeredTo, categoryId, departmentId } = search;
  const period = [answeredFrom, answeredTo].filter(Boolean).join(' ~ ');
  // 보고서의 숫자를 누르면 그 조건으로 열린다. 무엇이 걸려 있는지 보여 주고 한 번에 푼다.
  const narrowed =
    answeredBy !== undefined ||
    period !== '' ||
    categoryId !== undefined ||
    departmentId !== undefined;
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('lead')}</p>
        </div>
      </div>
      <nav className="hn-seg mb-3 max-w-full flex-wrap" aria-label={t('views')}>
        {(['todo', 'history'] as const).map((view) => (
          <Link
            key={view}
            to="/feedback"
            search={{ view }}
            activeOptions={{ exact: true }}
            aria-current={search.view === view && !narrowed ? 'true' : undefined}
          >
            {t(view)}
          </Link>
        ))}
      </nav>
      <div className="hn-panel">
        <div className="flex flex-wrap items-end gap-3 border-b border-line p-3">
          <FilterSelect
            label={tt('filter.kind')}
            value={search.kind}
            onChange={(v) =>
              void navigate({
                search: { ...search, kind: TICKET_KINDS.find((k) => k === v), page: 1 },
                replace: true,
              })
            }
            options={TICKET_KINDS.map((k) => [k, te(`kind.${k}`)])}
          />
          {narrowed && (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-fg-2">{tt('filter.active')}</span>
              {answeredBy !== undefined && (
                <span className="hn-badge">
                  {t('answeredBy')}:{' '}
                  <span translate="no">
                    {agents.find((a) => a.id === answeredBy)?.name ?? answeredBy}
                  </span>
                </span>
              )}
              {period && (
                <span className="hn-badge">
                  {t('answeredAt')}: {period}
                </span>
              )}
              {categoryId !== undefined && (
                <span className="hn-badge">{tt('filter.category')}</span>
              )}
              {departmentId !== undefined && (
                <span className="hn-badge">{tt('filter.department')}</span>
              )}
              <Link to="/feedback" search={{ view: 'history' }} className="text-brand-text">
                {tt('filter.reset')}
              </Link>
            </p>
          )}
        </div>
        <div className="px-4 empty:hidden">
          <FormError error={error} />
        </div>
        {data?.items.length === 0 && (
          <EmptyState>{search.view === 'todo' ? t('noTodo') : t('noHistory')}</EmptyState>
        )}
        <ul className="m-0 list-none p-0">
          {data?.items.map((f) => (
            <li key={f.id} className="grid gap-3 border-b border-line p-4">
              <p className="flex flex-wrap items-center gap-2">
                <StatusBadge status={f.ticketStatus} />
                <Link
                  to="/tickets/$id"
                  params={{ id: f.ticketId }}
                  className="min-w-0 break-words font-semibold text-fg"
                  translate="no"
                >
                  {f.ticketTitle}
                </Link>
                <span className="text-xs text-fg-2" translate="no">
                  {f.ticketNo}
                </span>
              </p>
              <FeedbackItem
                feedback={f}
                userId={user.id}
                closed={!isOpen(f.ticketStatus) && f.ticketStatus !== 'RESOLVED'}
              />
            </li>
          ))}
        </ul>
        {data && (
          <Pager
            page={search.page}
            pageSize={search.pageSize}
            total={data.total}
            onPage={(page) => void navigate({ search: { ...search, page } })}
          />
        )}
      </div>
    </>
  );
}
