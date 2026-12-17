import type { Change } from '@itoc/shared';
import { History } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import i18n from '@/i18n';
import { Panel } from './panel';
import { Time } from './ticket-bits';

/** 처음 등록할 때 비워 둔 항목은 변경이 아니므로 뺀다. */
export const shownKeys = ({ before, after }: Pick<Change, 'before' | 'after'>) =>
  Object.keys({ ...before, ...after }).filter(
    (key) => after?.[key] != null || before?.[key] != null,
  );

/** 감사 로그에서 온 변경 전후 값 */
export function Changes({ changes }: { changes: readonly Change[] }) {
  const { t } = useTranslation('ledger');
  return (
    <Panel title={t('detail.changes')} icon={History}>
      {changes.length === 0 && <p className="text-sm text-fg-2">{t('detail.noChanges')}</p>}
      <ChangeList changes={changes} />
    </Panel>
  );
}

/** 변경 전후 값 목록. 항목 이름은 ledger:field에 두고, 없으면 저장된 이름 그대로 보여 준다. */
export function ChangeValues({ change }: { change: Pick<Change, 'before' | 'after'> }) {
  const { t } = useTranslation('ledger');
  const field = (key: string) => {
    if (key.startsWith('specs.')) return <span translate="no">{key.slice(6)}</span>;
    if (i18n.exists(`ledger:field.${key}`)) return t(`field.${key}` as 'field.type');
    return <span translate="no">{key}</span>;
  };
  const value = (key: string, v: unknown) => {
    if (v === null || v === undefined) return t('none', { ns: 'common' });
    if (typeof v === 'boolean') return v ? t('yes', { ns: 'common' }) : t('no', { ns: 'common' });
    if (typeof v !== 'string') return <span translate="no">{JSON.stringify(v)}</span>;
    if (key === 'role' && i18n.exists(`common:role.${v}`))
      return t(`role.${v}` as 'role.AGENT', { ns: 'common' });
    for (const enumName of ['assetType', 'assetStatus', 'ipStatus'])
      if (['type', 'status'].includes(key) && i18n.exists(`enums:${enumName}.${v}`))
        return t(`${enumName}.${v}` as 'assetType.PRINTER', { ns: 'enums' });
    return <span translate="no">{v}</span>;
  };
  return (
    <ul className="m-0 mt-1 grid list-none gap-0.5 pl-4">
      {shownKeys(change).map((key) => (
        <li key={key} className="break-words">
          <span className="text-fg-2">{field(key)}:</span>{' '}
          {change.before && key in change.before && <>{value(key, change.before[key])} → </>}
          {value(key, change.after?.[key])}
        </li>
      ))}
    </ul>
  );
}

export function ChangeList({
  changes,
}: {
  changes: readonly (Change & { ticketNo?: string | null })[];
}) {
  const { t } = useTranslation('ledger');
  return (
    <ol className="m-0 grid list-none gap-3 p-0 text-sm">
      {changes.map((c) => (
        <li key={c.id}>
          <p className="flex flex-wrap gap-x-2">
            <Time value={c.createdAt} />
            <b>
              {i18n.exists(`ledger:action.${c.action}`)
                ? t(`action.${c.action}` as 'action.ASSET_CREATE')
                : c.action}
            </b>
            <span className="text-fg-2" translate="no">
              {c.actorName}
            </span>
            {c.ticketNo && (
              <span className="font-mono" translate="no">
                {c.ticketNo}
              </span>
            )}
          </p>
          <ChangeValues change={c} />
        </li>
      ))}
    </ol>
  );
}
