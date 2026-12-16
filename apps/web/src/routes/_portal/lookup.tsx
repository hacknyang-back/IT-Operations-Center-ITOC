import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { AccessForm } from '@/components/access-form';
import { MyRequests } from '@/components/my-requests';
import { Panel } from '@/components/panel';

export const Route = createFileRoute('/_portal/lookup')({ component: Lookup });

function Lookup() {
  const { t } = useTranslation('portal');
  const navigate = Route.useNavigate();
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('lookup.title')}</h1>
          <p className="hn-lead">{t('lookup.lead')}</p>
        </div>
      </div>
      <div className="hn-grid c2 items-start">
        <Panel title={t('mine.lookup')}>
          <AccessForm
            onOpened={(ticketNo) =>
              void navigate({ to: '/requests/$ticketNo', params: { ticketNo } })
            }
          />
        </Panel>
        <MyRequests />
      </div>
    </>
  );
}
