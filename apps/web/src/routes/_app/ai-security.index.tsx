import {
  blockListQuery,
  checkListQuery,
  PC_STATES,
  type PcState,
  pcListQuery,
  skillListQuery,
} from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { StateBadge } from '@/components/ai';
import { Blocks, Devices, Skills } from '@/components/ai-guard';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { Pager } from '@/components/pager';
import { Time } from '@/components/ticket-bits';
import { checksQuery, pcsQuery } from '@/lib/ai';

const VIEWS = ['pcs', 'results', 'skills', 'blocks', 'devices'] as const;

export const Route = createFileRoute('/_app/ai-security/')({
  validateSearch: pcListQuery
    .extend(checkListQuery.pick({ unlinked: true, assetId: true }).shape)
    .extend(skillListQuery.pick({ status: true }).shape)
    .extend(blockListQuery.pick({ reason: true, deviceId: true, from: true, to: true }).shape)
    .extend({ view: z.enum(VIEWS).default('pcs') }),
  component: AiSecurity,
});

function AiSecurity() {
  const { t } = useTranslation('ai');
  const { view, page, pageSize, status, reason, deviceId, from, to } = Route.useSearch();
  const { user } = Route.useRouteContext();
  const navigate = Route.useNavigate();
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('staff.title')}</h1>
          <p className="hn-lead">{t('staff.lead')}</p>
        </div>
      </div>
      <nav className="hn-seg mb-3 max-w-full flex-wrap" aria-label={t('staff.views')}>
        {VIEWS.map((v) => (
          <Link
            key={v}
            to="/ai-security"
            search={{ view: v }}
            aria-current={view === v ? 'true' : undefined}
          >
            {t(`staff.${v}`)}
          </Link>
        ))}
      </nav>
      {view === 'pcs' && <Pcs />}
      {view === 'results' && <Results />}
      {view === 'skills' && (
        <Skills
          search={{ page, pageSize, status }}
          role={user.role}
          onSearch={(next) =>
            void navigate({ search: { view, status, ...next }, replace: !next.page })
          }
        />
      )}
      {view === 'blocks' && (
        <Blocks
          search={{ page, pageSize, reason, deviceId, from, to }}
          onSearch={(next) =>
            void navigate({
              search: { view, reason, deviceId, from, to, ...next },
              replace: !next.page,
            })
          }
        />
      )}
      {view === 'devices' && <Devices role={user.role} />}
    </>
  );
}

function Pcs() {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { page, pageSize, state, q } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, error, isFetching } = useQuery(pcsQuery({ page, pageSize, state, q }));
  const set = (change: { state?: PcState; q?: string }) =>
    void navigate({ search: { view: 'pcs', state, q, ...change }, replace: true });
  return (
    <>
      <div className="itoc-cards mb-3" data-count="6">
        {PC_STATES.map((s) => (
          <Link
            key={s}
            to="/ai-security"
            search={{ view: 'pcs', state: s, q }}
            className="itoc-card"
            aria-current={state === s ? 'true' : undefined}
          >
            <span>{te(`pcState.${s}`)}</span>
            <b data-testid={`pcs-${s}`}>{data?.counts[s] ?? '–'}</b>
          </Link>
        ))}
      </div>
      <p className="mb-3 text-sm text-fg-2">{t('staff.countNote')}</p>
      {data && data.unlinked > 0 && (
        <p className="hn-guard warn mb-3">
          <span>
            {t('staff.unlinked', { count: data.unlinked })}{' '}
            <Link
              to="/ai-security"
              search={{ view: 'results', unlinked: true }}
              className="text-brand-text underline"
            >
              {t('staff.unlinkedOpen')}
            </Link>
          </span>
        </p>
      )}
      <div className="hn-panel">
        <form
          className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: String(new FormData(e.currentTarget).get('q')).trim() || undefined });
          }}
        >
          <Field
            key={q ?? ''}
            label={t('search', { ns: 'tickets' })}
            name="q"
            type="search"
            defaultValue={q}
            placeholder={t('staff.searchHint')}
            maxLength={100}
            className="col-span-2"
          />
          <FilterSelect
            label={t('staff.state')}
            value={state}
            onChange={(v) => set({ state: PC_STATES.find((s) => s === v) })}
            options={PC_STATES.map((s) => [s, te(`pcState.${s}`)])}
          />
        </form>
        <FormError error={error} />
        <div className="hn-table-wrap" aria-busy={isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('staff.state')}</th>
                <th scope="col">{t('staff.asset')}</th>
                <th scope="col">{t('staff.pcName')}</th>
                <th scope="col">{t('staff.user')}</th>
                <th scope="col">{t('staff.checkedAt')}</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((pc) => (
                <tr key={pc.assetId}>
                  <td>
                    <StateBadge state={pc.state} />
                  </td>
                  <td data-label={t('staff.asset')}>
                    <Link
                      to="/assets/$id"
                      params={{ id: pc.assetId }}
                      className="font-semibold text-fg"
                      translate="no"
                    >
                      {pc.assetTag}
                    </Link>{' '}
                    <span className="text-xs text-fg-2" translate="no">
                      {pc.model}
                    </span>
                  </td>
                  <td data-label={t('staff.pcName')} translate="no">
                    {pc.hostname}
                  </td>
                  <td data-label={t('staff.user')} translate="no">
                    {[pc.employeeName, pc.departmentName].filter(Boolean).join(' · ')}
                  </td>
                  <td data-label={t('staff.checkedAt')}>
                    {pc.checkId && pc.checkedAt ? (
                      <Link
                        to="/ai-security/$id"
                        params={{ id: pc.checkId }}
                        className="text-brand-text"
                      >
                        <Time value={pc.checkedAt} />
                      </Link>
                    ) : (
                      <span className="text-fg-2">{t('staff.never')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.items.length === 0 && <EmptyState>{t('staff.noPcs')}</EmptyState>}
        {data && (
          <Pager
            page={page}
            pageSize={pageSize}
            total={data.total}
            onPage={(next) => void navigate({ search: { view: 'pcs', state, q, page: next } })}
          />
        )}
      </div>
    </>
  );
}

function Results() {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { page, pageSize, unlinked, assetId } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data, error, isFetching } = useQuery(checksQuery({ page, pageSize, unlinked, assetId }));
  return (
    <div className="hn-panel">
      <div className="border-b border-line p-3">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand"
            checked={unlinked ?? false}
            onChange={(e) =>
              void navigate({
                search: { view: 'results', unlinked: e.currentTarget.checked || undefined },
                replace: true,
              })
            }
          />
          {t('staff.onlyUnlinked')}
        </label>
      </div>
      <FormError error={error} />
      <div className="hn-table-wrap" aria-busy={isFetching}>
        <table className="hn-table stack">
          <thead>
            <tr>
              <th scope="col">{t('result.verdict')}</th>
              <th scope="col">{t('staff.pcName')}</th>
              <th scope="col">{t('staff.asset')}</th>
              <th scope="col">{t('staff.ticket')}</th>
              <th scope="col">{t('staff.receivedAt')}</th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((c) => (
              <tr key={c.id}>
                <td>
                  <StateBadge state={c.verdict} />
                </td>
                <td data-label={t('staff.pcName')}>
                  <Link
                    to="/ai-security/$id"
                    params={{ id: c.id }}
                    className="break-all font-semibold text-fg"
                    translate="no"
                  >
                    {c.pcName}
                  </Link>{' '}
                  <span className="text-xs text-fg-2">{te(`aiPlatform.${c.platform}`)}</span>
                </td>
                <td data-label={t('staff.asset')}>
                  {c.assetTag ? (
                    <span translate="no">{c.assetTag}</span>
                  ) : (
                    <span className="hn-badge warn">{t('staff.notLinked')}</span>
                  )}
                </td>
                <td data-label={t('staff.ticket')}>
                  {c.ticketId && (
                    <Link
                      to="/tickets/$id"
                      params={{ id: c.ticketId }}
                      className="text-brand-text"
                      translate="no"
                    >
                      {c.ticketNo}
                    </Link>
                  )}
                </td>
                <td data-label={t('staff.receivedAt')}>
                  <Time value={c.createdAt} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data?.items.length === 0 && <EmptyState>{t('staff.noResults')}</EmptyState>}
      {data && (
        <Pager
          page={page}
          pageSize={pageSize}
          total={data.total}
          onPage={(next) =>
            void navigate({ search: { view: 'results', unlinked, assetId, page: next } })
          }
        />
      )}
    </div>
  );
}
