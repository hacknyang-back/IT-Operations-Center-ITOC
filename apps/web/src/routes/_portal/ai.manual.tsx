import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Emergency } from '@/components/ai';
import { Panel } from '@/components/panel';

export const Route = createFileRoute('/_portal/ai/manual')({ component: Manual });

const SECTIONS = [
  { key: 'paste', lines: ['a', 'b', 'c'], note: true },
  { key: 'skill', lines: ['a', 'b', 'c', 'd'], note: false },
  { key: 'command', lines: ['a', 'b', 'c'], note: false },
  { key: 'agent', lines: ['a', 'b', 'c'], note: false },
  { key: 'check', lines: ['a', 'b', 'c'], note: true },
] as const;

function Manual() {
  const { t } = useTranslation('ai');
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/ai" className="text-brand-text">
              {t('home.title')}
            </Link>
          </p>
          <h1 className="hn-h1">{t('manual.title')}</h1>
          <p className="hn-lead">{t('manual.lead')}</p>
        </div>
      </div>
      <Emergency />
      <div className="grid gap-4">
        {SECTIONS.map(({ key, lines, note }) => (
          <Panel key={key} title={t(`manual.${key}.title`)}>
            <ul className="m-0 grid list-disc gap-1.5 pl-5">
              {lines.map((l) => (
                <li key={l}>{t(`manual.${key}.${l}` as 'manual.paste.a')}</li>
              ))}
            </ul>
            {note && (
              <p className="hn-guard mt-3 text-sm">
                {t(`manual.${key}.note` as 'manual.paste.note')}
              </p>
            )}
          </Panel>
        ))}
      </div>
    </>
  );
}
