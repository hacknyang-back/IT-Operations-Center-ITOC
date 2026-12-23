import { can, freeAddresses, id as idSchema, ipRange, type SubnetDetail } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, notFound } from '@tanstack/react-router';
import { Grid3x3, Info, List, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AddressMap } from '@/components/address-map';
import { AddressPanel } from '@/components/address-panel';
import { Changes } from '@/components/changes';
import { Dialog } from '@/components/dialog';
import { FormError } from '@/components/form';
import { IpTable } from '@/components/ip-table';
import { LedgerNote } from '@/components/ledger-note';
import { Facts, Panel } from '@/components/panel';
import { StaleNotice, usePinned } from '@/components/stale-notice';
import { SubnetForm } from '@/components/subnet-form';
import { apiSend } from '@/lib/api';
import { subnetQuery } from '@/lib/ledger';

export const Route = createFileRoute('/_app/network/$id')({
  params: {
    parse: ({ id }) => ({ id: idSchema.safeParse(id).data ?? 0 }),
    stringify: ({ id }) => ({ id: String(id) }),
  },
  // 선택한 주소를 URL에 둬서 장비·요청 화면에서 바로 열 수 있게 한다.
  validateSearch: z.object({ address: z.ipv4().optional().catch(undefined) }),
  beforeLoad: ({ params }) => {
    if (!params.id) throw notFound();
  },
  component: SubnetPage,
});

function SubnetPage() {
  const { id } = Route.useParams();
  const { data, error } = useQuery(subnetQuery(id));
  return (
    <>
      <FormError error={error} />
      {data && <Detail key={id} subnet={data} />}
    </>
  );
}

function Detail({ subnet }: { subnet: SubnetDetail }) {
  const { t } = useTranslation('ledger');
  const { user } = Route.useRouteContext();
  const { address } = Route.useSearch();
  const navigate = Route.useNavigate();
  const writable = can(user.role, 'network.write');
  const [dialog, setDialog] = useState<'edit' | 'delete' | null>(null);
  /** 삭제 창을 열 때 본 서브넷 */
  const { base, stale, refresh } = usePinned(subnet);
  const remove = useMutation({
    mutationFn: () =>
      apiSend('POST', `/api/subnets/${subnet.id}/delete`, { version: base.version }),
    onSuccess: () => navigate({ to: '/network' }),
  });
  const free = freeAddresses(
    subnet,
    subnet.ips.map((ip) => ip.address),
    5,
  );
  const name = (v: string | null) => v && <span translate="no">{v}</span>;
  return (
    <>
      <div className="hn-page-head">
        <div>
          <p className="hn-eyebrow" translate="no">
            {subnet.vlanNo !== null ? `VLAN ${subnet.vlanNo} ${subnet.vlanName}` : 'VLAN -'}
          </p>
          <h1 className="hn-h1" translate="no">
            <span className="font-mono">{subnet.cidr}</span> {subnet.name}
          </h1>
        </div>
        {writable && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="hn-btn" onClick={() => setDialog('edit')}>
              {t('network.editSubnet')}
            </button>
            <button
              type="button"
              className="hn-btn danger"
              onClick={() => {
                refresh();
                setDialog('delete');
              }}
            >
              {t('network.deleteSubnet')}
            </button>
          </div>
        )}
      </div>
      <LedgerNote />
      <div className="hn-grid main-side">
        <div className="hn-grid">
          {/* 더 큰 대역은 칸이 수백 개를 넘어 맵 대신 표만 보여 준다. */}
          {ipRange(subnet.cidr).size <= 256 && (
            <Panel title={t('network.map')} icon={Grid3x3}>
              <AddressMap subnet={subnet} />
            </Panel>
          )}
          <Panel title={`${t('network.registered')} (${subnet.ips.length})`} icon={List}>
            {subnet.ips.length === 0 ? (
              <p className="text-sm text-fg-2">{t('network.noRegistered')}</p>
            ) : (
              <IpTable ips={subnet.ips} />
            )}
          </Panel>
        </div>
        <div className="hn-grid">
          <Panel title={t('network.suggest')} icon={Sparkles}>
            {free.length === 0 && <p className="text-sm">{t('network.noFree')}</p>}
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {free.map((ip) => (
                <li key={ip}>
                  <Link
                    to="/network/$id"
                    params={{ id: subnet.id }}
                    search={{ address: ip }}
                    className="hn-btn sm font-mono"
                    translate="no"
                  >
                    {ip}
                  </Link>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-fg-2">{t('network.suggestHint')}</p>
          </Panel>
          <Panel title={t('network.info')} icon={Info}>
            <Facts
              items={[
                [
                  t('network.usage'),
                  t('network.usageOf', {
                    used: (subnet.usable - subnet.free).toLocaleString(),
                    usable: subnet.usable.toLocaleString(),
                  }),
                ],
                [t('network.free'), subnet.free.toLocaleString()],
                [t('field.gateway'), name(subnet.gateway)],
                [t('field.dnsServers'), name(subnet.dnsServers.join(', '))],
                [t('field.location'), name(subnet.location)],
                [t('field.purpose'), name(subnet.purpose)],
              ]}
            />
          </Panel>
          <Changes changes={subnet.changes} />
        </div>
      </div>
      <Dialog
        open={address !== undefined}
        title={address ?? ''}
        onClose={() => void navigate({ search: {}, replace: true })}
      >
        {address && <AddressPanel key={address} address={address} />}
      </Dialog>
      <Dialog
        open={dialog === 'edit'}
        title={t('network.editSubnet')}
        onClose={() => setDialog(null)}
      >
        <SubnetForm subnet={subnet} onDone={() => setDialog(null)} />
      </Dialog>
      <Dialog
        open={dialog === 'delete'}
        title={t('network.deleteSubnet')}
        onClose={() => {
          remove.reset();
          setDialog(null);
        }}
      >
        <div className="grid gap-4">
          <p>{t('network.confirmDelete', { name: subnet.cidr })}</p>
          <FormError error={remove.error} />
          {stale && !remove.isPending && (
            <StaleNotice
              action={t('stale.continue', { ns: 'common' })}
              onRefresh={() => {
                remove.reset();
                refresh();
              }}
            >
              <span translate="no">
                {subnet.cidr} {subnet.name}
              </span>
            </StaleNotice>
          )}
          <button
            type="button"
            className="hn-btn danger justify-self-start"
            disabled={remove.isPending}
            onClick={() => remove.mutate()}
          >
            {t('network.deleteSubnet')}
          </button>
        </div>
      </Dialog>
    </>
  );
}
