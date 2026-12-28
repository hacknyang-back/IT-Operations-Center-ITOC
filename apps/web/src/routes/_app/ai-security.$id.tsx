import { can, type CheckDetail, idParams } from '@itoc/shared';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CheckResult, StateBadge } from '@/components/ai';
import { FormError } from '@/components/form';
import { Facts, Panel } from '@/components/panel';
import { type Option, SearchSelect } from '@/components/search-select';
import { Time } from '@/components/ticket-bits';
import { checkQuery } from '@/lib/ai';
import { apiSend } from '@/lib/api';
import { searchAssets } from '@/lib/ledger';

export const Route = createFileRoute('/_app/ai-security/$id')({
  params: { parse: idParams.parse, stringify: ({ id }) => ({ id: String(id) }) },
  loader: ({ context, params }) => context.queryClient.ensureQueryData(checkQuery(params.id)),
  component: CheckPage,
});

function CheckPage() {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { user } = Route.useRouteContext();
  const { data: check } = useSuspenseQuery(checkQuery(Route.useParams().id));
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow">
            <Link to="/ai-security" search={{ view: 'results' }} className="text-brand-text">
              {t('staff.results')}
            </Link>
          </p>
          <h1 className="hn-h1 break-all" translate="no">
            {check.pcName}
          </h1>
          <p className="hn-lead">{t('staff.untrusted')}</p>
        </div>
      </div>
      <div className="hn-grid main-side">
        <Panel title={t('result.title')} meta={<StateBadge state={check.verdict} />}>
          <CheckResult verdict={check.verdict} items={check.items} skills={check.skills} />
        </Panel>
        <div className="grid content-start gap-4">
          <Panel title={t('staff.about')}>
            <Facts
              items={[
                [t('staff.receivedAt'), <Time key="t" value={check.createdAt} />],
                [
                  t('staff.program'),
                  `${te(`aiPlatform.${check.platform}`)} · ${check.programVersion}`,
                ],
                [
                  t('staff.address'),
                  <span key="ip" className="font-mono" translate="no">
                    {check.clientIp}
                  </span>,
                ],
                [
                  t('staff.asset'),
                  check.assetId && (
                    <Link
                      key="a"
                      to="/assets/$id"
                      params={{ id: check.assetId }}
                      className="text-brand-text"
                      translate="no"
                    >
                      {check.assetTag}
                    </Link>
                  ),
                ],
                [t('staff.linkedBy'), check.linkedBy && te(`checkLink.${check.linkedBy}`)],
                [
                  t('staff.ticket'),
                  check.ticketId && (
                    <Link
                      key="r"
                      to="/tickets/$id"
                      params={{ id: check.ticketId }}
                      className="text-brand-text"
                      translate="no"
                    >
                      {check.ticketNo}
                    </Link>
                  ),
                ],
              ]}
            />
          </Panel>
          {!check.assetId && can(user.role, 'ai.manage') && <LinkPanel check={check} />}
          {!check.assetId && !can(user.role, 'ai.manage') && (
            <p className="hn-guard warn text-sm">{t('staff.askLead')}</p>
          )}
        </div>
      </div>
    </>
  );
}

function LinkPanel({ check }: { check: CheckDetail }) {
  const { t } = useTranslation('ai');
  const queryClient = useQueryClient();
  const { candidate } = check;
  const [asset, setAsset] = useState<Option | null>(
    candidate && { id: candidate.id, label: candidate.assetTag, detail: candidate.model },
  );
  const link = useMutation({
    mutationFn: (assetId: number) =>
      apiSend('POST', `/api/ai/checks/${check.id}/link`, { assetId }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['ai'] }),
  });
  return (
    <Panel title={t('staff.link')}>
      <div className="grid gap-3">
        <p className="text-sm">{t('staff.linkHint')}</p>
        {candidate && <p className="text-sm text-fg-2">{t('staff.candidate')}</p>}
        <SearchSelect
          label={t('staff.asset')}
          value={asset}
          onChange={setAsset}
          queryKey={['asset-search']}
          search={searchAssets}
        />
        <FormError error={link.error} />
        <button
          type="button"
          className="hn-btn primary"
          disabled={!asset || link.isPending}
          onClick={() => asset && link.mutate(asset.id)}
        >
          {t('staff.linkButton')}
        </button>
      </div>
    </Panel>
  );
}
