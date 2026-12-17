import { AUDIT_ACTIONS, AUDIT_ENTITIES, auditListQuery } from '@itoc/shared';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ChangeValues, shownKeys } from '@/components/changes';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { Pager } from '@/components/pager';
import { Time } from '@/components/ticket-bits';
import i18n from '@/i18n';
import { auditQuery } from '@/lib/admin';
import { requirePermission } from '@/lib/session';

export const Route = createFileRoute('/_app/audit')({
  validateSearch: auditListQuery,
  beforeLoad: ({ context }) => requirePermission(context.user, 'audit.read'),
  component: Audit,
});

/** 지금은 쓰지 않는 행위·대상·역할이 과거 기록에 있을 수 있다. 그때는 저장된 값을 그대로 보여 준다. */
const label = (key: string, value: string) =>
  i18n.exists(key) ? i18n.t(key as 'common:appName') : value;

function Audit() {
  const { t } = useTranslation('admin');
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const list = useQuery(auditQuery(search));
  const { page, pageSize, ...filter } = search;
  const set = (change: Partial<typeof filter>) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });
  const targetName = list.data?.items[0]?.entityLabel ?? filter.entityId ?? '';
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('audit.title')}</h1>
          <p className="hn-lead">{t('audit.lead')}</p>
        </div>
      </div>
      <div className="hn-panel">
        <div className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-5">
          <Field
            label={t('audit.from')}
            type="date"
            value={filter.from ?? ''}
            onChange={(e) => set({ from: e.currentTarget.value || undefined })}
          />
          <Field
            label={t('audit.to')}
            type="date"
            value={filter.to ?? ''}
            onChange={(e) => set({ to: e.currentTarget.value || undefined })}
          />
          <FilterSelect
            label={t('audit.action')}
            value={filter.action}
            onChange={(v) => set({ action: AUDIT_ACTIONS.find((a) => a === v) })}
            options={AUDIT_ACTIONS.map((a) => [a, t(`auditAction.${a}`, { ns: 'enums' })])}
          />
          <FilterSelect
            label={t('audit.actor')}
            value={filter.actorId}
            onChange={(v) => set({ actorId: v ? Number(v) : undefined })}
            options={(list.data?.actors ?? []).map((a) => [a.id, `${a.name} (${a.loginId})`])}
            isName
          />
          <FilterSelect
            label={t('audit.entity')}
            value={filter.entityType}
            onChange={(v) =>
              set({ entityType: AUDIT_ENTITIES.find((e) => e === v), entityId: undefined })
            }
            options={AUDIT_ENTITIES.map((e) => [e, t(`auditEntity.${e}`, { ns: 'enums' })])}
          />
          {filter.entityId && (
            <p className="col-span-2 flex items-center gap-2 text-sm md:col-span-5">
              {t('audit.entity')}
              <b translate="no">{targetName}</b>
              <button
                type="button"
                className="hn-btn ghost icon sm"
                aria-label={t('remove', { ns: 'common', name: targetName })}
                onClick={() => set({ entityId: undefined })}
              >
                <X className="hn-i sm" />
              </button>
            </p>
          )}
        </div>
        <FormError error={list.error} />
        <div className="hn-table-wrap" aria-busy={list.isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('audit.when')}</th>
                <th scope="col">{t('audit.action')}</th>
                <th scope="col">{t('audit.actor')}</th>
                <th scope="col">{t('audit.entity')}</th>
                <th scope="col">{t('audit.changes')}</th>
                <th scope="col">{t('audit.ip')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.items.map((log) => {
                const changed = shownKeys(log).length;
                return (
                  <tr key={log.id}>
                    <td>
                      <Time value={log.createdAt} />
                    </td>
                    <td data-label={t('audit.action')}>
                      {label(`enums:auditAction.${log.action}`, log.action)}
                    </td>
                    <td data-label={t('audit.actor')}>
                      {log.actorId === null ? (
                        <span className="text-fg-2">{t('audit.noActor')}</span>
                      ) : (
                        <>
                          <span translate="no">{log.actorName ?? `#${log.actorId}`}</span>
                          {log.actorRole && (
                            <span className="block text-xs text-fg-2">
                              {label(`common:role.${log.actorRole}`, log.actorRole)}
                            </span>
                          )}
                        </>
                      )}
                    </td>
                    <td data-label={t('audit.entity')}>
                      {log.entityType && (
                        <span className="block text-xs text-fg-2">
                          {label(`enums:auditEntity.${log.entityType}`, log.entityType)}
                        </span>
                      )}
                      {log.entityId && (
                        <Link
                          to="/audit"
                          search={{
                            entityType: AUDIT_ENTITIES.find((e) => e === log.entityType),
                            entityId: log.entityId,
                          }}
                          className="block text-brand-text"
                          title={t('audit.onlyThis')}
                          translate="no"
                        >
                          {log.entityLabel ?? `#${log.entityId}`}
                        </Link>
                      )}
                    </td>
                    <td data-label={t('audit.changes')} className="min-w-0">
                      {changed > 0 && (
                        <details>
                          <summary className="cursor-pointer text-brand-text">
                            {t('audit.changeCount', { count: changed })}
                          </summary>
                          <ChangeValues change={log} />
                        </details>
                      )}
                    </td>
                    <td data-label={t('audit.ip')} className="font-mono text-xs" translate="no">
                      {log.ipAddress}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {list.data?.items.length === 0 && <EmptyState>{t('audit.empty')}</EmptyState>}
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
