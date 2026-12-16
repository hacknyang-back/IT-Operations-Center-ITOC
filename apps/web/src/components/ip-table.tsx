import type { IpListItem, IpStatus } from '@itoc/shared';
import type { Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { AddressLink } from './address-link';

/** 상태 배지와 주소 맵이 같은 색을 쓴다. */
const BADGE: Record<IpStatus, string> = {
  ASSIGNED: 'brand',
  RESERVED: 'warn',
  DHCP_POOL: 'ok',
  DEPRECATED: 'err',
};

export function IpStatusBadge({ status }: { status: IpStatus }) {
  const { t } = useTranslation('enums');
  return <span className={`hn-badge ${BADGE[status]}`}>{t(`ipStatus.${status}`)}</span>;
}

export function IpTable({
  ips,
  showSubnet,
  bodyRef,
}: {
  ips: readonly IpListItem[];
  showSubnet?: boolean;
  bodyRef?: Ref<HTMLTableSectionElement>;
}) {
  const { t } = useTranslation('ledger');
  return (
    <div className="hn-table-wrap">
      <table className="hn-table stack">
        <thead>
          <tr>
            <th scope="col">{t('network.address')}</th>
            <th scope="col">{t('field.status')}</th>
            <th scope="col">{t('field.hostname')}</th>
            <th scope="col">{t('field.asset')}</th>
            <th scope="col">{t('field.user')}</th>
            <th scope="col">{t('field.macAddress')}</th>
            <th scope="col">{t('field.purpose')}</th>
            {showSubnet && <th scope="col">{t('network.subnet')}</th>}
          </tr>
        </thead>
        <tbody ref={bodyRef}>
          {ips.map((ip) => (
            <tr key={ip.id}>
              <td>
                <AddressLink ip={ip} />
              </td>
              <td data-label={t('field.status')}>
                <IpStatusBadge status={ip.status} />
              </td>
              <td data-label={t('field.hostname')} className="font-mono text-xs" translate="no">
                {ip.hostname}
              </td>
              <td data-label={t('field.asset')} className="font-mono text-xs" translate="no">
                {ip.assetTag}
              </td>
              <td data-label={t('field.user')} translate="no">
                {ip.employeeName}
              </td>
              <td data-label={t('field.macAddress')} className="font-mono text-xs" translate="no">
                {ip.macAddress}
              </td>
              <td data-label={t('field.purpose')} translate="no">
                {ip.purpose}
              </td>
              {showSubnet && (
                <td data-label={t('network.subnet')} translate="no">
                  {ip.subnetName}
                  <span className="block text-xs text-fg-2">
                    {ip.subnetCidr}
                    {ip.vlanNo !== null && ` · VLAN ${ip.vlanNo}`}
                  </span>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
