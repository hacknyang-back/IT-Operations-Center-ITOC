import { expect, it } from 'vitest';
import { periods } from './reports.ts';

it('주는 월요일에 시작하고 달과 해를 넘긴다', () => {
  expect(periods('2026-12-16')).toEqual({
    today: { from: '2026-12-16', to: '2026-12-16' },
    thisWeek: { from: '2026-12-14', to: '2026-12-16' },
    lastWeek: { from: '2026-12-07', to: '2026-12-13' },
    thisMonth: { from: '2026-12-01', to: '2026-12-16' },
    lastMonth: { from: '2026-11-01', to: '2026-11-30' },
  });
  // 일요일은 앞 주에 속한다.
  expect(periods('2027-01-03')).toMatchObject({
    thisWeek: { from: '2026-12-28', to: '2027-01-03' },
    lastMonth: { from: '2026-12-01', to: '2026-12-31' },
  });
});
