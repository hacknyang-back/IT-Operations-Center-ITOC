import type { Permission } from '@itoc/shared';
import {
  type Adapter,
  registerIcons,
} from '../../../../packages/hacknyang-shared-foundation/dist/hn-foundation.esm.js';

// 공통 디자인에 없는 아이콘(24×24 선 path)
registerIcons({
  plus: ['M12 5v14M5 12h14'],
  external: ['M10 5H5v14h14v-5', 'M14 4.5h5.5V10M19.5 4.5 11 13'],
  laptop: ['M5.5 5h13v10h-13z', 'M3 18.5h18'],
  hands: ['M4 5.5h16v10H12l-4.5 4v-4H4z', 'M9.8 9a2.2 2.2 0 1 1 3 2c-.6.3-.8.6-.8 1.2M12 13.6v.1'],
  seat: ['M7 4.5h10v8H7z', 'M4.5 10v6h15v-6M12 16v4M8.5 20h7'],
  robot: ['M5 9h14v10H5z', 'M12 5.5V9M9.5 5.5h5M9.5 13v2M14.5 13v2M2.5 12.5v3M21.5 12.5v3'],
  network: ['M9 4h6v5H9zM3.5 15.5h6v5h-6zM14.5 15.5h6v5h-6z', 'M12 9v3.5M6.5 15.5v-3h11v3'],
});

export const NAV = [
  { id: 'dashboard', href: '/dashboard', icon: 'home', permission: 'dashboard.read' },
  { id: 'tickets', href: '/tickets?status=OPEN', icon: 'ticket', permission: 'ticket.readAll' },
  { id: 'register', href: '/tickets/new', icon: 'plus', permission: 'ticket.work' },
  { id: 'feedback', href: '/feedback?view=todo', icon: 'hands', permission: 'ticket.readAll' },
  { id: 'reports', href: '/reports', icon: 'chart', permission: 'report.create' },
  { id: 'assets', href: '/assets', icon: 'laptop', permission: 'asset.read' },
  { id: 'network', href: '/network', icon: 'network', permission: 'network.read' },
  { id: 'employees', href: '/employees', icon: 'user', permission: 'employee.read' },
  { id: 'seats', href: '/seats', icon: 'seat', permission: 'employee.read' },
  { id: 'aiSecurity', href: '/ai-security', icon: 'robot', permission: 'ai.read' },
  { id: 'users', href: '/users', icon: 'settings', permission: 'user.manage' },
  { id: 'audit', href: '/audit', icon: 'list', permission: 'audit.read' },
  { id: 'security', href: '/security', icon: 'shield', permission: 'audit.read' },
  { id: 'portal', href: '/', icon: 'external', permission: null },
] as const satisfies {
  id: string;
  href: string;
  icon: string;
  permission: Permission | null;
}[];

export type NavId = (typeof NAV)[number]['id'];

/** 주소에 해당하는 메뉴. /tickets/new처럼 겹치면 더 긴 쪽이다. */
export const activeNav = (pathname: string): NavId | undefined =>
  NAV.map(({ id, href }) => ({ id, path: href.split('?')[0] ?? href }))
    .filter(({ path }) => path !== '/' && `${pathname}/`.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0]?.id;

/** 공통 틀에 넘기는 ITOC의 브랜드와 메뉴 */
export const shellAdapter = (
  label: (id: NavId) => string,
  allowed: (permission: Permission) => boolean,
): Adapter => ({
  brand: {
    family: 'HackNyang',
    name: 'ITOC',
    href: '/dashboard',
    mascot: { src: '/brand/atlas-176.png', alt: 'Atlas' },
  },
  nav: NAV.filter((item) => !item.permission || allowed(item.permission)).map(
    ({ id, href, icon }) => ({ id, href, icon, label: label(id) }),
  ),
  storagePrefix: 'itoc',
});
