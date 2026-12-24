import { findTransition, type TicketStatus } from '@itoc/shared';
import { count, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { createFirstAdmin } from '../src/db/first-install.ts';
import { resetDatabase } from '../src/db/reset.ts';
import * as s from '../src/db/schema.ts';
import { generateSeed, seedDatabase } from '../src/db/seed.ts';
import { verifyPassword } from '../src/lib/password.ts';
import { testOwnerUrl } from './db-urls.ts';
import { connectApp } from './helpers.ts';

const now = new Date('2026-12-16T14:30:00+09:00');
const input = {
  seed: 42,
  now,
  passwordHash: 'x',
  categories: [
    'PC',
    'NETWORK',
    'SOFTWARE',
    'PRINTER',
    'ACCOUNT',
    'ETC',
    'INSPECTION',
    'BACKUP_CHECK',
    'REPLACEMENT',
    'PREVENTIVE',
  ].map((code, i) => ({ id: i + 1, code, defaultPriority: 'P3' as const })),
  slaMinutes: { P1: 240, P2: 480, P3: 4320, P4: 7200 },
};
const rows = generateSeed(input);

describe('generateSeed', () => {
  it('같은 시드는 같은 데이터를, 다른 시드는 다른 데이터를 만든다', () => {
    expect(generateSeed(input)).toEqual(rows);
    expect(generateSeed({ ...input, seed: 43 }).tickets).not.toEqual(rows.tickets);
  });

  it('DESIGN.md 12장의 규모를 따른다', () => {
    const byRole = Object.groupBy(rows.users, (u) => u.role ?? '');
    expect(Object.keys(byRole).sort()).toEqual(['ADMIN', 'AGENT', 'LEAD']);
    expect(rows.employees).toHaveLength(206); // 직원 200명 + IT팀 6명
    expect(byRole.AGENT).toHaveLength(4);
    expect(byRole.LEAD).toHaveLength(1);
    expect(byRole.ADMIN).toHaveLength(1);
    expect([rows.departments.length, rows.vlans.length, rows.subnets.length]).toEqual([10, 5, 6]);
    expect(Math.abs(rows.assets.length - 260)).toBeLessThanOrEqual(10);
    expect(Math.abs(rows.ipAddresses.length - 300)).toBeLessThanOrEqual(10);
    const requests = rows.tickets.filter((t) => t.kind === 'REQUEST').length;
    expect(Math.abs(requests - 1200)).toBeLessThanOrEqual(30);
    expect(Math.abs(rows.tickets.length - requests - 150)).toBeLessThanOrEqual(10);
  });

  it('모든 이력이 전이표를 따르고, 이력의 끝이 현재 상태와 같다', () => {
    const eventsOf = Map.groupBy(rows.ticketEvents, (e) => e.ticketId);
    for (const ticket of rows.tickets) {
      let status: TicketStatus = 'NEW';
      let last = ticket.createdAt;
      for (const event of eventsOf.get(ticket.id) ?? []) {
        expect(Number(event.createdAt)).toBeGreaterThanOrEqual(Number(last));
        last = event.createdAt as Date;
        if (event.type !== 'STATUS' && event.type !== 'REOPEN') continue;
        const to = event.toValue as TicketStatus;
        const actor = event.byRequester ? 'REQUESTER' : event.actorId ? 'STAFF' : 'SYSTEM';
        const step = `${ticket.ticketNo} ${status}→${to} (${actor})`;
        expect(event.fromValue, step).toBe(status);
        const transition = findTransition(ticket.kind, status, to, actor);
        expect(transition, step).toBeDefined();
        expect(Boolean(event.reason), step).toBe(transition?.requires === 'reason');
        status = to;
      }
      expect(ticket.status).toBe(status);
      expect(Boolean(ticket.resolvedAt)).toBe(['RESOLVED', 'CLOSED'].includes(status));
      expect(Number(last)).toBeLessThanOrEqual(now.getTime());
    }
  });

  it('지연·재오픈·미배정 사례가 있고, 담당자의 작업시간은 겹치지 않는다', () => {
    const open = rows.tickets.filter((t) =>
      ['NEW', 'ASSIGNED', 'IN_PROGRESS', 'ON_HOLD'].includes(t.status),
    );
    expect(open.filter((t) => Number(t.dueAt) < now.getTime()).length).toBeGreaterThan(5);
    expect(open.filter((t) => !t.assigneeId).length).toBeGreaterThan(0);
    expect(rows.tickets.filter((t) => t.reopenCount > 0).length).toBeGreaterThan(20);
    for (const logs of Map.groupBy(rows.workLogs, (w) => w.agentId).values()) {
      const sorted = logs.toSorted((a, b) => Number(a.startedAt) - Number(b.startedAt));
      sorted.slice(1).forEach((log, i) => {
        expect(Number(log.startedAt)).toBeGreaterThanOrEqual(Number(sorted[i]?.endedAt));
      });
    }
  });

  it('자산의 현재 사용자는 열린 지급 이력과 일치하고 한 장비의 이력은 겹치지 않는다', () => {
    const open = new Map(
      rows.assetAssignments.filter((a) => !a.returnedAt).map((a) => [a.assetId, a.employeeId]),
    );
    for (const asset of rows.assets) {
      expect(open.get(asset.id)).toBe(asset.currentEmployeeId ?? undefined);
    }
    for (const a of rows.assetAssignments) {
      if (!a.returnedAt) continue;
      const next = rows.assetAssignments.find((b) => b.assetId === a.assetId && !b.returnedAt);
      expect(a.returnedAt.getTime()).toBeLessThan(Number(next?.assignedAt ?? Infinity));
    }
  });
});

describe('운영 최초 설치', () => {
  it('예시 데이터의 계정은 저마다 다른 비밀번호를 받고, 모두 첫 로그인에서 바꿔야 한다', async () => {
    await resetDatabase(testOwnerUrl);
    const passwordOf = (loginId: string) => `first-password-${loginId}`;
    await seedDatabase(testOwnerUrl, { passwordOf });
    const db = connectApp();
    try {
      const accounts = await db.select().from(s.users);
      expect(accounts).toHaveLength(6);
      for (const { loginId, passwordHash, mustChangePassword } of accounts) {
        expect(mustChangePassword).toBe(true);
        for (const other of accounts) {
          const same = await verifyPassword(passwordHash, passwordOf(other.loginId));
          expect(same).toBe(other.loginId === loginId);
        }
      }
    } finally {
      await db.$client.end();
    }
  }, 30_000); // 비밀번호를 36번 확인한다. 느린 PC에서는 기본 5초를 넘는다.

  it('빈 DB에 관리자 하나만 만들고, 다시 실행하면 거부한다', async () => {
    await resetDatabase(testOwnerUrl);
    await createFirstAdmin(testOwnerUrl, 'first-password');
    const db = connectApp();
    try {
      const [admin, ...others] = await db.select().from(s.users);
      expect(others).toEqual([]);
      expect(admin).toMatchObject({ loginId: 'admin', role: 'ADMIN', mustChangePassword: true });
      expect(await verifyPassword(admin?.passwordHash ?? '', 'first-password')).toBe(true);
      expect((await db.select().from(s.appSettings))[0]?.dataMode).toBe('LIVE');
      await expect(createFirstAdmin(testOwnerUrl, 'first-password')).rejects.toThrow(/이미/);
      await expect(
        seedDatabase(testOwnerUrl, { passwordOf: () => 'first-password' }),
      ).rejects.toThrow(/이미/);
    } finally {
      await db.$client.end();
    }
  });
});

describe('seedDatabase', () => {
  it('DB 제약을 모두 통과하고, 번호가 이어지며, 두 번은 실행되지 않는다', async () => {
    await resetDatabase(testOwnerUrl);
    const setup = connectApp();
    await setup.update(s.appSettings).set({ dataMode: 'LIVE' });
    await setup.$client.end();
    const options = { password: '샘플-비밀번호-0001', now };
    const counts = await seedDatabase(testOwnerUrl, options);
    const db = connectApp();
    try {
      expect(await db.select().from(s.appSettings)).toMatchObject([{ dataMode: 'SAMPLE' }]);
      const [tickets] = await db.select({ n: count() }).from(s.tickets);
      expect(tickets?.n).toBe(counts.tickets);
      const [admin] = await db.select().from(s.users).where(eq(s.users.loginId, 'admin'));
      expect(await verifyPassword(admin?.passwordHash ?? '', options.password)).toBe(true);
      const [added] = await db.insert(s.departments).values({ code: 'X', name: 'X' }).returning();
      expect(added?.id).toBe((counts.departments ?? 0) + 1);
    } finally {
      await db.$client.end();
    }
    await expect(seedDatabase(testOwnerUrl, options)).rejects.toThrow(/이미 사용자가 있는/);
  });
});
