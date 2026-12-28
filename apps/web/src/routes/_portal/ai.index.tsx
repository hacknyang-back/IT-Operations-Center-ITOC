import { createFileRoute, Link } from '@tanstack/react-router';
import { BookOpen, ScanSearch, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Emergency } from '@/components/ai';

export const Route = createFileRoute('/_portal/ai/')({ component: AiHome });

const ACTIONS = [
  { to: '/ai/manual', key: 'manual', icon: BookOpen },
  { to: '/ai/check', key: 'check', icon: ScanSearch },
  { to: '/ai/report', key: 'report', icon: ShieldAlert },
] as const;

function AiHome() {
  const { t } = useTranslation('ai');
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('home.title')}</h1>
          <p className="hn-lead">{t('home.lead')}</p>
        </div>
      </div>
      <Emergency />
      <div className="grid gap-4 md:grid-cols-3">
        {ACTIONS.map(({ to, key, icon: Icon }) => (
          <Link key={key} to={to} className="hn-panel grid gap-2 p-5 text-fg no-underline">
            <Icon className="hn-i text-brand-text" aria-hidden />
            <b className="text-lg">{t(`home.${key}`)}</b>
            <span className="text-sm text-fg-2">{t(`home.${key}Hint`)}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
