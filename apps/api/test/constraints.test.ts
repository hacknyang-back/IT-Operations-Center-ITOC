import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as s from '../src/db/schema.ts';
import { connectApp, connectOwner, createEmployee, createUser } from './helpers.ts';

const db = connectApp();
const owner = connectOwner();
afterAll(() => Promise.all([db.$client.end(), owner.$client.end()]));

/** Drizzle이 감싼 PostgreSQL 오류의 코드와 제약 이름을 비교한다. */
const violates = (code: string, constraint?: string) => ({
  cause: expect.objectContaining(constraint ? { code, constraint } : { code }),
});
const UNIQUE = '23505';
const EXCLUSION = '23P01';
const CHECK = '23514';
const DENIED = '42501';

async function createSubnet(cidr: string) {
  const [row] = await db.insert(s.subnets).values({ cidr, name: cidr }).returning();
  if (!row) throw new Error('서브넷을 만들지 못했습니다.');
  return row.id;
}

describe('서브넷과 IP', () => {
  it('겹치는 서브넷은 거부한다', async () => {
    await createSubnet('10.1.0.0/24');
    await expect(createSubnet('10.1.0.128/25')).rejects.toMatchObject(
      violates(EXCLUSION, 'subnets_no_overlap'),
    );
    await createSubnet('10.1.1.0/24');
  });

  it('같은 IP를 동시에 10번 등록해도 하나만 성공한다', async () => {
    const subnetId = await createSubnet('10.2.0.0/24');
    const results = await Promise.allSettled(
      Array.from({ length: 10 }, () =>
        db.insert(s.ipAddresses).values({ subnetId, address: '10.2.0.10' }),
      ),
    );
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const reasons = results.filter((r) => r.status === 'rejected').map((r) => r.reason);
    expect(reasons).toEqual(
      reasons.map(() => expect.objectContaining(violates(UNIQUE, 'ip_addresses_address_unique'))),
    );
  });

  it.each(['10.3.1.5', '10.3.0.0', '10.3.0.255'])(
    '%s는 10.3.0.0/24에 등록할 수 없다',
    async (address) => {
      await db.insert(s.subnets).values({ cidr: '10.3.0.0/24', name: 'x' }).onConflictDoNothing();
      const [subnet] = await db.select().from(s.subnets).where(eq(s.subnets.cidr, '10.3.0.0/24'));
      await expect(
        db.insert(s.ipAddresses).values({ subnetId: subnet?.id ?? 0, address }),
      ).rejects.toMatchObject(violates(CHECK, 'ip_in_subnet'));
    },
  );

  it('/31은 두 주소를 모두 쓸 수 있다', async () => {
    const subnetId = await createSubnet('10.4.0.0/31');
    const rows = await db
      .insert(s.ipAddresses)
      .values([
        { subnetId, address: '10.4.0.0' },
        { subnetId, address: '10.4.0.1' },
      ])
      .returning();
    expect(rows).toHaveLength(2);
  });

  it('IPv6와 대역 주소는 등록할 수 없다', async () => {
    const subnetId = await createSubnet('10.5.0.0/24');
    for (const address of ['2001:db8::/32', '10.5.0.0/28']) {
      await expect(db.insert(s.ipAddresses).values({ subnetId, address })).rejects.toMatchObject(
        violates(CHECK),
      );
    }
  });

  it('등록된 IP가 빠지도록 서브넷을 줄일 수 없다', async () => {
    const id = await createSubnet('10.6.0.0/24');
    await db.insert(s.ipAddresses).values({ subnetId: id, address: '10.6.0.200' });
    const resize = (cidr: string) => db.update(s.subnets).set({ cidr }).where(eq(s.subnets.id, id));
    await expect(resize('10.6.0.0/25')).rejects.toMatchObject(violates(CHECK, 'subnet_covers_ips'));
    await resize('10.6.0.128/25');
  });

  it('서브넷 축소와 IP 등록이 동시에 와도 범위 밖 IP가 남지 않는다', async () => {
    const id = await createSubnet('10.7.0.0/24');
    let shrink: Promise<unknown> | undefined;
    await db.transaction(async (tx) => {
      await tx.insert(s.ipAddresses).values({ subnetId: id, address: '10.7.0.200' });
      shrink = db
        .update(s.subnets)
        .set({ cidr: '10.7.0.0/25' })
        .where(eq(s.subnets.id, id))
        .then(
          () => 'shrunk',
          (err: unknown) => err,
        );
      await tx.execute(sql`select pg_sleep(0.2)`);
    });
    expect(await shrink).toMatchObject(violates(CHECK, 'subnet_covers_ips'));
  });
});

describe('자산·위치·요청', () => {
  let userId: number;
  let employeeId: number;
  beforeAll(async () => {
    userId = (await createUser(db)).id;
    employeeId = (await createEmployee(db)).id;
  });

  it('한 장비를 동시에 두 사람에게 지급할 수 없다', async () => {
    const [asset] = await db
      .insert(s.assets)
      .values({ assetTag: 'T-1', type: 'LAPTOP', manufacturer: 'LG', model: 'gram' })
      .returning();
    const assign = () =>
      db.insert(s.assetAssignments).values({
        assetId: asset?.id ?? 0,
        employeeId,
        assignedAt: new Date(),
        assignedBy: userId,
      });
    const results = await Promise.allSettled([assign(), assign(), assign()]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    await db.update(s.assetAssignments).set({ returnedAt: new Date() });
    await assign();
  });

  it('층·실이 비어 있어도 같은 위치는 중복 등록되지 않는다', async () => {
    await db.insert(s.locations).values({ building: '별관' });
    await expect(db.insert(s.locations).values({ building: '별관' })).rejects.toMatchObject(
      violates(UNIQUE, 'locations_place_unique'),
    );
  });

  it('요청에는 요청자가, 해결에는 조치 내용이 있어야 한다', async () => {
    const [category] = await db.select().from(s.categories).limit(1);
    const base = {
      ticketNo: 'T-1',
      title: 't',
      description: 'd',
      categoryId: category?.id ?? 0,
      priority: 'P3',
      createdBy: userId,
    } as const;
    await expect(
      db.insert(s.tickets).values({ ...base, kind: 'REQUEST', channel: 'PHONE' }),
    ).rejects.toMatchObject(violates(CHECK, 'tickets_requester_by_kind'));
    const request = { ...base, kind: 'REQUEST', requesterName: '김직원' } as const;
    await expect(
      db.insert(s.tickets).values({ ...request, channel: 'PHONE', createdBy: null }),
    ).rejects.toMatchObject(violates(CHECK, 'tickets_channel_by_kind'));
    await expect(
      db.insert(s.tickets).values({ ...base, kind: 'INTERNAL', status: 'RESOLVED' }),
    ).rejects.toMatchObject(violates(CHECK, 'tickets_resolution_required'));
  });
});

describe('설정', () => {
  it('app_settings는 마이그레이션이 만든 한 행만 존재한다', async () => {
    expect(await db.select().from(s.appSettings)).toMatchObject([
      { id: true, dataMode: 'SAMPLE', autoCloseDays: 7, autoCloseHours: 168 },
    ]);
    await expect(db.insert(s.appSettings).values({})).rejects.toMatchObject(violates(UNIQUE));
    await expect(db.insert(s.appSettings).values({ id: false })).rejects.toMatchObject(
      violates(CHECK, 'app_settings_single_row'),
    );
  });

  it('사용자의 언어와 테마는 기본값이 있고 정해진 값만 받는다', async () => {
    const user = await createUser(db);
    expect(user).toMatchObject({ locale: 'ko', theme: 'system' });
    for (const [column, constraint] of [
      ['locale', 'users_locale'],
      ['theme', 'users_theme'],
    ] as const) {
      await expect(
        db.execute(sql`update users set ${sql.identifier(column)} = 'x' where id = ${user.id}`),
      ).rejects.toMatchObject(violates(CHECK, constraint));
    }
  });
});

describe('감사 로그', () => {
  it('앱 계정도 소유자도 수정·삭제할 수 없다', async () => {
    await db.insert(s.auditLogs).values({ action: 'TEST' });
    for (const conn of [db, owner]) {
      await expect(conn.update(s.auditLogs).set({ action: 'X' })).rejects.toMatchObject(
        violates(DENIED),
      );
      await expect(conn.delete(s.auditLogs)).rejects.toMatchObject(violates(DENIED));
    }
    await expect(owner.execute(sql`truncate audit_logs`)).rejects.toMatchObject(violates(DENIED));
  });
});
