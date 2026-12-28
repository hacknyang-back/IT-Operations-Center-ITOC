import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, Outlet, useNavigate } from '@tanstack/react-router';
import { LogOut } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '@/components/auth-card';
import { BuildInfo, SampleDataBadge } from '@/components/chrome';
import { Dialog } from '@/components/dialog';
import { FormError } from '@/components/form';
import { PreferenceControls } from '@/components/preference-controls';
import { apiSend } from '@/lib/api';
import { dropDrafts } from '@/lib/drafts';
import { cachedTickets, myTicketsQuery } from '@/lib/intake';
import { useLive } from '@/lib/live';

/** 로그인 없이 쓰는 직원 화면의 공통 틀 */
export const Route = createFileRoute('/_portal')({ component: PortalLayout });

function PortalLayout() {
  const { t } = useTranslation('portal');
  const { data: mine = [] } = useQuery(myTicketsQuery);
  // 이 브라우저가 연 요청이 있을 때만 잇고, 요청을 더 열거나 지우면 새로 잇는다.
  useLive(
    '/api/intake/events',
    mine.length > 0 ? mine.map((ticket) => ticket.ticketNo).join() : null,
  );
  return (
    <div className="hn grid min-h-dvh grid-rows-[auto_1fr_auto] bg-page" data-density="comfortable">
      <header className="itoc-bar flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
        <Link to="/" className="flex items-center gap-2.5 no-underline">
          <img src="/brand/atlas-176.png" alt="" width="36" height="36" />
          <Wordmark />
        </Link>
        <SampleDataBadge />
        <nav className="flex flex-wrap items-center gap-1" aria-label={t('nav.label')}>
          <Link to="/" activeOptions={{ exact: true }} className="hn-btn ghost sm">
            {t('nav.new')}
          </Link>
          <Link to="/lookup" className="hn-btn ghost sm">
            {t('nav.lookup')}
          </Link>
          <Link to="/ai" className="hn-btn ghost sm">
            {t('nav.ai')}
          </Link>
        </nav>
        <span className="flex-1" />
        {mine.length > 0 && <EndLookup />}
        <Link to="/login" className="hn-btn ghost sm">
          {t('nav.staff')}
        </Link>
        <PreferenceControls />
      </header>
      <main className="mx-auto w-full max-w-[1120px] px-4 py-6">
        <Outlet />
      </main>
      <footer className="flex flex-wrap gap-x-4 border-t border-line px-4 py-2 text-xs text-fg-2">
        <BuildInfo />
        <Link to="/trust">{t('nav.trust')}</Link>
      </footer>
    </div>
  );
}

/** 여러 사람이 쓰는 PC에서 조회를 끝낸다. 기억한 요청, 받아 둔 내용, 쓰던 글을 모두 지운다. */
function EndLookup() {
  const { t } = useTranslation('portal');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [asking, setAsking] = useState(false);
  const end = useMutation({
    mutationFn: () => apiSend('DELETE', '/api/intake/tickets'),
    onSuccess: async () => {
      dropDrafts();
      await navigate({ to: '/' });
      queryClient.removeQueries(cachedTickets);
      setAsking(false);
    },
  });
  return (
    <>
      <button type="button" className="hn-btn sm" onClick={() => setAsking(true)}>
        <LogOut className="hn-i sm" aria-hidden />
        {t('end.title')}
      </button>
      <Dialog open={asking} title={t('end.title')} onClose={() => setAsking(false)}>
        <div className="grid gap-4">
          <p>{t('end.confirm')}</p>
          <p className="text-sm text-fg-2">{t('mine.forgetHint')}</p>
          <FormError error={end.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="hn-btn" onClick={() => setAsking(false)}>
              {t('cancel', { ns: 'common' })}
            </button>
            <button
              type="button"
              className="hn-btn primary"
              disabled={end.isPending}
              onClick={() => end.mutate()}
            >
              {t('end.confirmButton')}
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
