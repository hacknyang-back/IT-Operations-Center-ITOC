import { can, USER_ROLES } from './index.ts';
import { expect, it } from 'vitest';
import { activeNav, shellAdapter } from '../../apps/web/src/lib/nav.ts';
import { validateAdapter } from '../hacknyang-shared-foundation/dist/hn-foundation.esm.js';

it('역할마다 공통 틀이 받아들이는 메뉴를 만든다', () => {
  const menus = USER_ROLES.map((role) => {
    const adapter = shellAdapter(
      (id) => id,
      (permission) => can(role, permission),
    );
    expect(validateAdapter(adapter), role).toEqual([]);
    return [role, adapter.nav.map((item) => item.id)];
  });
  const work = [
    'dashboard',
    'tickets',
    'register',
    'feedback',
    'reports',
    'assets',
    'network',
    'employees',
    'seats',
    'aiSecurity',
  ];
  expect(Object.fromEntries(menus)).toEqual({
    AGENT: [...work, 'portal'],
    LEAD: [...work, 'audit', 'security', 'portal'],
    ADMIN: [...work, 'users', 'audit', 'security', 'portal'],
  });
});

it('주소로 현재 메뉴를 찾는다', () => {
  expect(activeNav('/tickets')).toBe('tickets');
  expect(activeNav('/tickets/12')).toBe('tickets');
  expect(activeNav('/tickets/new')).toBe('register');
  expect(activeNav('/network/ips')).toBe('network');
  expect(activeNav('/notifications')).toBeUndefined();
});
