import { createFileRoute, Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { Emergency } from '@/components/ai';
import { MyRequests } from '@/components/my-requests';
import { NewRequest } from '@/components/request-form';

export const Route = createFileRoute('/_portal/ai/report')({ component: Report });

function Report() {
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
          <h1 className="hn-h1">{t('report.title')}</h1>
          <p className="hn-lead">{t('report.lead')}</p>
        </div>
      </div>
      <Emergency />
      <div className="hn-grid main-side">
        <NewRequest incident />
        <MyRequests />
      </div>
    </>
  );
}
