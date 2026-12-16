import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

export const Route = createFileRoute('/_app/')({ component: Home });

function Home() {
  const { t } = useTranslation();
  const { user } = Route.useRouteContext();
  return (
    <>
      <h1 className="hn-h1">{t('home.greeting', { name: user.name })}</h1>
      <div className="hn-empty">
        <img src="/brand/atlas-empty.svg" alt="" width="240" height="171" className="mx-auto" />
        {t('home.empty')}
      </div>
    </>
  );
}
