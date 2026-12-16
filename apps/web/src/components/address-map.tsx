import { IP_STATUSES, intToIp, ipRange, type IpStatus, type SubnetDetail } from '@itoc/shared';
import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';

const CELL: Record<IpStatus | 'FREE', string> = {
  ASSIGNED: 'bg-brand-soft text-brand-text border-brand',
  RESERVED: 'bg-warn-soft text-warn border-warn',
  DHCP_POOL: 'bg-ok-soft text-ok border-ok',
  DEPRECATED: 'bg-err-soft text-err border-err',
  FREE: 'bg-surface text-fg-2 border-line',
};

/** /24 이하 서브넷의 모든 주소. 칸마다 마지막 자리 숫자와 상태를 읽을 수 있는 이름을 준다. */
export function AddressMap({ subnet }: { subnet: SubnetDetail }) {
  const { t } = useTranslation('ledger');
  const { start, size, first, last } = ipRange(subnet.cidr);
  const byAddress = new Map(subnet.ips.map((ip) => [ip.address, ip]));
  return (
    <div className="grid gap-3">
      <ul
        className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-xs"
        aria-label={t('network.legend')}
      >
        {([...IP_STATUSES, 'FREE'] as const).map((s) => (
          <li key={s} className="flex items-center gap-1.5">
            <span className={`size-3 rounded-sm border ${CELL[s]}`} aria-hidden />
            {s === 'FREE' ? t('network.free') : t(`ipStatus.${s}`, { ns: 'enums' })}
            <span className="tabular-nums text-fg-2">
              {s === 'FREE' ? subnet.free : subnet.counts[s]}
            </span>
          </li>
        ))}
      </ul>
      <ol
        className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))] gap-1 p-0"
        translate="no"
      >
        {Array.from({ length: size }, (_, i) => start + i).map((n) => {
          const address = intToIp(n);
          const octet = n % 256;
          const cell =
            'flex h-7 items-center justify-center rounded-sm border font-mono text-xs no-underline';
          if (n < first || n > last) {
            const what = n < first ? t('network.network') : t('network.broadcast');
            return (
              <li key={n} className={`${cell} border-dashed text-fg-2`} title={what}>
                {octet}
                <span className="sr-only"> {what}</span>
              </li>
            );
          }
          const ip = byAddress.get(address);
          const label = [
            address,
            ip ? t(`ipStatus.${ip.status}`, { ns: 'enums' }) : t('network.free'),
            address === subnet.gateway && t('network.gateway'),
            ip?.hostname ?? ip?.assetTag ?? ip?.purpose,
            ip?.employeeName,
          ]
            .filter(Boolean)
            .join(' · ');
          return (
            <li key={n}>
              <Link
                to="/network/$id"
                params={{ id: subnet.id }}
                search={{ address }}
                className={`${cell} ${CELL[ip?.status ?? 'FREE']} ${address === subnet.gateway ? 'font-semibold underline' : ''}`}
                title={label}
                aria-label={label}
              >
                {octet}
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
