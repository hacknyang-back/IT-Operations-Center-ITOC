import { describe, expect, it } from 'vitest';
import { freeAddresses, intToIp, ipRange, ipToInt, isNetworkAddress } from './network.ts';

const hosts = (cidr: string) => {
  const { first, last, usable } = ipRange(cidr);
  return [intToIp(first), intToIp(last), usable];
};

describe('IPv4 계산', () => {
  it('주소와 숫자를 오간다', () => {
    for (const ip of ['0.0.0.0', '10.10.10.254', '192.168.0.1', '255.255.255.255'])
      expect(intToIp(ipToInt(ip))).toBe(ip);
  });

  it('줄 수 있는 범위', () => {
    expect(hosts('10.0.1.0/24')).toEqual(['10.0.1.1', '10.0.1.254', 254]);
    expect(hosts('192.168.2.0/23')).toEqual(['192.168.2.1', '192.168.3.254', 510]);
    expect(hosts('10.0.0.4/30')).toEqual(['10.0.0.5', '10.0.0.6', 2]);
    expect(hosts('10.0.0.4/31')).toEqual(['10.0.0.4', '10.0.0.5', 2]);
    expect(hosts('10.0.0.4/32')).toEqual(['10.0.0.4', '10.0.0.4', 1]);
    expect(hosts('0.0.0.0/0')[1]).toBe('255.255.255.254');
  });

  it('호스트 부분이 남은 CIDR을 가려낸다', () => {
    expect(isNetworkAddress('10.10.2.0/23')).toBe(true);
    expect(isNetworkAddress('10.10.3.0/23')).toBe(false);
    expect(isNetworkAddress('200.1.1.0/24')).toBe(true);
  });

  it('빈 IP는 등록된 주소와 게이트웨이를 뺀 앞 주소부터', () => {
    const subnet = { cidr: '10.0.0.0/29', gateway: '10.0.0.1' };
    expect(freeAddresses(subnet, ['10.0.0.2', '10.0.0.4'], 2)).toEqual(['10.0.0.3', '10.0.0.5']);
    expect(
      freeAddresses(subnet, ['10.0.0.2', '10.0.0.3', '10.0.0.4', '10.0.0.5', '10.0.0.6'], 5),
    ).toEqual([]);
  });
});
