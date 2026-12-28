import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { MyRequests } from '@/components/my-requests';
import { NewRequest } from '@/components/request-form';

export const Route = createFileRoute('/_portal/')({ component: NewRequestPage });

function NewRequestPage() {
  const { t } = useTranslation('portal');
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('lead')}</p>
        </div>
      </div>
      <div className="hn-grid main-side">
        <NewRequest />
        <MyRequests />
      </div>
    </>
  );
}
