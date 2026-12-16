import type { QueryClient } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  type ErrorComponentProps,
  Link,
  Outlet,
  useRouter,
} from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { MessagePage } from '@/components/message-page';
import { errorText } from '@/lib/api';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Outlet,
  notFoundComponent: NotFound,
  errorComponent: LoadError,
});

function NotFound() {
  const { t } = useTranslation();
  return (
    <MessagePage title={t('notFound')}>
      <Link to="/" className="hn-btn">
        {t('goHome')}
      </Link>
    </MessagePage>
  );
}

export function LoadError({ error }: ErrorComponentProps) {
  const { t } = useTranslation();
  const router = useRouter();
  return (
    <MessagePage title={t('loadFailed')}>
      <p role="alert" className="text-fg-2">
        {errorText(error)}
      </p>
      <button type="button" className="hn-btn" onClick={() => void router.invalidate()}>
        {t('retry')}
      </button>
    </MessagePage>
  );
}
