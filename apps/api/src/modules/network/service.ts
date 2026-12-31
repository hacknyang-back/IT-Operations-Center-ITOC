import {
  type createIpRequest,
  type ErrorCode,
  type IP_STATUSES,
  type ipFields,
  type IpFilter,
  type IpListQuery,
  ipRange,
  ipToInt,
  isNetworkAddress,
  LABELS,
  type Locale,
  type releaseIpRequest,
  type SubnetListItem,
  type subnetFields,
  type updateIpRequest,
  type updateSubnetRequest,
  type updateVlanRequest,
  type vlanFields,
} from '@itoc/shared';
import { and, asc, count, desc, eq, gt, ilike, or, type SQL, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  assets,
  employees,
  ipAddresses,
  ipEvents,
  locations,
  subnets,
  tickets,
  users,
  vlans,
} from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { ledgerCsv } from '../../lib/export.ts';
import { CONSTRAINT_ERRORS, dbError } from '../../lib/db-errors.ts';
import { AppError } from '../../lib/errors.ts';
import { changesOf, diff } from '../../lib/history.ts';
import { likePattern, visibleTickets } from '../tickets/filter.ts';
import { locationLabel } from '../tickets/queries.ts';
import type { Tx } from '../tickets/service.ts';

type Reader = Pick<Db, 'select'>;

// ── VLAN ──

export const listVlans = (db: Db) =>
  db
    .select({
      id: vlans.id,
      vlanNo: vlans.vlanNo,
      name: vlans.name,
      description: vlans.description,
      subnetCount: count(subnets.id),
      version: vlans.version,
    })
    .from(vlans)
    .leftJoin(subnets, eq(subnets.vlanId, vlans.id))
    .groupBy(vlans.id)
    .orderBy(vlans.vlanNo);

const vlanSnapshot = (v: typeof vlans.$inferSelect) => ({
  vlanNo: v.vlanNo,
  name: v.name,
  description: v.description,
});

export function createVlan(db: Db, req: FastifyRequest, fields: z.output<typeof vlanFields>) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(vlans).values(fields).returning();
    if (!row) throw new Error('VLAN을 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'VLAN_CREATE',
      entityType: 'vlan',
      entityId: row.id,
      after: vlanSnapshot(row),
    });
    return { id: row.id };
  });
}

async function lockVlan(tx: Tx, id: number, version: number) {
  const [row] = await tx.select().from(vlans).where(eq(vlans.id, id)).for('update');
  if (!row) throw new AppError('NOT_FOUND');
  if (row.version !== version) throw new AppError('VERSION_CONFLICT');
  return row;
}

export function updateVlan(
  db: Db,
  req: FastifyRequest,
  id: number,
  { version, ...fields }: z.output<typeof updateVlanRequest>,
) {
  return db.transaction(async (tx) => {
    const before = await lockVlan(tx, id, version);
    const [after] = await tx
      .update(vlans)
      .set({ ...fields, description: fields.description ?? null, version: version + 1 })
      .where(eq(vlans.id, id))
      .returning();
    const changed = after && diff(vlanSnapshot(before), vlanSnapshot(after));
    if (changed)
      await writeAudit(tx, req, {
        action: 'VLAN_UPDATE',
        entityType: 'vlan',
        entityId: id,
        ...changed,
      });
  });
}

export function deleteVlan(db: Db, req: FastifyRequest, id: number, version: number) {
  return db.transaction(async (tx) => {
    const row = await lockVlan(tx, id, version);
    const [used] = await tx.select({ n: count() }).from(subnets).where(eq(subnets.vlanId, id));
    if (used?.n) throw new AppError('NETWORK_IN_USE');
    await tx.delete(vlans).where(eq(vlans.id, id));
    await writeAudit(tx, req, {
      action: 'VLAN_DELETE',
      entityType: 'vlan',
      entityId: id,
      before: vlanSnapshot(row),
    });
  });
}

// ── 서브넷 ──

const countOf = (status: (typeof IP_STATUSES)[number]) =>
  sql<number>`count(${ipAddresses.id}) FILTER (WHERE ${ipAddresses.status} = ${status})`.mapWith(
    Number,
  );

/** 미할당 수 = 줄 수 있는 주소 수 - 대장에 등록된 수. 대시보드도 이 목록을 더한다. */
export async function listSubnets(db: Reader, where?: SQL): Promise<SubnetListItem[]> {
  const rows = await db
    .select({
      id: subnets.id,
      cidr: subnets.cidr,
      name: subnets.name,
      purpose: subnets.purpose,
      vlanId: subnets.vlanId,
      vlanNo: vlans.vlanNo,
      vlanName: vlans.name,
      location: locationLabel,
      ASSIGNED: countOf('ASSIGNED'),
      RESERVED: countOf('RESERVED'),
      DHCP_POOL: countOf('DHCP_POOL'),
      DEPRECATED: countOf('DEPRECATED'),
    })
    .from(subnets)
    .leftJoin(vlans, eq(vlans.id, subnets.vlanId))
    .leftJoin(locations, eq(locations.id, subnets.locationId))
    .leftJoin(ipAddresses, eq(ipAddresses.subnetId, subnets.id))
    .where(where)
    .groupBy(subnets.id, vlans.id, locations.id)
    .orderBy(subnets.cidr);
  return rows.map(({ ASSIGNED, RESERVED, DHCP_POOL, DEPRECATED, ...subnet }) => {
    const { usable } = ipRange(subnet.cidr);
    return {
      ...subnet,
      usable,
      counts: { ASSIGNED, RESERVED, DHCP_POOL, DEPRECATED },
      free: usable - ASSIGNED - RESERVED - DHCP_POOL - DEPRECATED,
    };
  });
}

const ipText = sql<string>`host(${ipAddresses.address})`;

const ipColumns = {
  id: ipAddresses.id,
  address: ipText,
  status: ipAddresses.status,
  hostname: ipAddresses.hostname,
  macAddress: ipAddresses.macAddress,
  assetId: ipAddresses.assetId,
  assetTag: assets.assetTag,
  employeeId: ipAddresses.ownerEmployeeId,
  employeeNo: employees.employeeNo,
  employeeName: employees.name,
  purpose: ipAddresses.purpose,
  note: ipAddresses.note,
  version: ipAddresses.version,
  subnetId: subnets.id,
  subnetCidr: subnets.cidr,
  subnetName: subnets.name,
  vlanNo: vlans.vlanNo,
  vlanName: vlans.name,
};

const selectIps = (db: Reader) =>
  db
    .select(ipColumns)
    .from(ipAddresses)
    .innerJoin(subnets, eq(subnets.id, ipAddresses.subnetId))
    .leftJoin(vlans, eq(vlans.id, subnets.vlanId))
    .leftJoin(assets, eq(assets.id, ipAddresses.assetId))
    .leftJoin(employees, eq(employees.id, ipAddresses.ownerEmployeeId))
    .$dynamic();

/** 목록·내보내기·대시보드 집계가 같은 조건을 쓴다. */
export function ipConditions(f: IpFilter) {
  const q = f.q && likePattern(f.q);
  const hex = (f.q ?? '').replace(/[\s:.-]/g, '').toLowerCase();
  return and(
    q
      ? or(
          sql`${ipText} ILIKE ${q}`,
          // 장비마다 다른 MAC 표기로도 찾을 수 있게 구분 기호를 빼고 비교한다.
          /^[\da-f]{6,12}$/.test(hex)
            ? sql`replace(${ipAddresses.macAddress}::text, ':', '') LIKE ${likePattern(hex)}`
            : undefined,
          ilike(ipAddresses.hostname, q),
          ilike(ipAddresses.purpose, q),
          ilike(assets.assetTag, q),
          ilike(employees.name, q),
          ilike(employees.employeeNo, q),
        )
      : undefined,
    f.status && eq(ipAddresses.status, f.status),
    f.subnetId ? eq(ipAddresses.subnetId, f.subnetId) : undefined,
  );
}

export async function listIps(db: Pick<Db, 'select'>, query: IpListQuery) {
  const where = ipConditions(query);
  const [total] = await db
    .select({ n: count() })
    .from(ipAddresses)
    .leftJoin(assets, eq(assets.id, ipAddresses.assetId))
    .leftJoin(employees, eq(employees.id, ipAddresses.ownerEmployeeId))
    .where(where);
  const items = await selectIps(db)
    .where(where)
    .orderBy(asc(ipAddresses.address))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: total?.n ?? 0 };
}

const CSV_COLUMNS = [
  'address',
  'status',
  'hostname',
  'macAddress',
  'assetTag',
  'employeeNo',
  'employeeName',
  'purpose',
  'note',
  'subnetCidr',
  'subnetName',
  'vlanNo',
] as const;

export async function exportIps(db: Db, filter: IpFilter, locale: Locale) {
  const label = LABELS[locale];
  return ledgerCsv(
    db,
    CSV_COLUMNS.map((c) => label.ipColumn[c]),
    (tx, after, limit) =>
      selectIps(tx)
        .where(
          and(
            ipConditions(filter),
            after === undefined ? undefined : gt(ipAddresses.address, after),
          ),
        )
        .orderBy(ipAddresses.address)
        .limit(limit),
    (r) => r.address,
    (r) => CSV_COLUMNS.map((c) => (c === 'status' ? label.ipStatus[r.status] : r[c])),
  );
}

async function subnetRow(db: Reader, id: number) {
  // version을 먼저 읽는다. 두 조회 사이에 다른 사람이 저장하면, 옛 내용에 새 version이 붙어
  // 그 저장을 모르고 덮어쓰는 대신 409가 난다.
  const [row] = await db
    .select({
      gateway: sql<string | null>`host(${subnets.gateway})`,
      dnsServers: sql<
        string[]
      >`ARRAY(SELECT host(d) FROM unnest(${subnets.dnsServers}) WITH ORDINALITY AS x(d, n) ORDER BY n)`,
      locationId: subnets.locationId,
      version: subnets.version,
    })
    .from(subnets)
    .where(eq(subnets.id, id));
  const [item] = await listSubnets(db, eq(subnets.id, id));
  if (!item || !row) throw new AppError('NOT_FOUND');
  return { ...item, ...row };
}

export async function getSubnet(db: Db, id: number) {
  const subnet = await subnetRow(db, id);
  return {
    ...subnet,
    ips: await selectIps(db).where(eq(ipAddresses.subnetId, id)).orderBy(asc(ipAddresses.address)),
    changes: await changesOf(db, 'subnet', id),
  };
}

async function subnetSnapshot(tx: Tx, id: number) {
  const s = await subnetRow(tx, id);
  return {
    cidr: s.cidr,
    name: s.name,
    vlan: s.vlanNo === null ? null : `${s.vlanNo} ${s.vlanName}`,
    gateway: s.gateway,
    dnsServers: s.dnsServers.join(', ') || null,
    location: s.location,
    purpose: s.purpose,
  };
}

function subnetValues(f: z.output<typeof subnetFields>) {
  if (!isNetworkAddress(f.cidr)) throw new AppError('SUBNET_INVALID');
  const { first, last } = ipRange(f.cidr);
  const gateway = f.gateway && ipToInt(f.gateway);
  if (gateway && (gateway < first || gateway > last)) throw new AppError('GATEWAY_OUTSIDE');
  return {
    cidr: f.cidr,
    name: f.name,
    vlanId: f.vlanId ?? null,
    gateway: f.gateway,
    dnsServers: f.dnsServers,
    locationId: f.locationId ?? null,
    purpose: f.purpose ?? null,
  };
}

export function createSubnet(db: Db, req: FastifyRequest, fields: z.output<typeof subnetFields>) {
  const values = subnetValues(fields);
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(subnets).values(values).returning({ id: subnets.id });
    if (!row) throw new Error('서브넷을 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'SUBNET_CREATE',
      entityType: 'subnet',
      entityId: row.id,
      after: await subnetSnapshot(tx, row.id),
    });
    return row;
  });
}

async function lockSubnet(tx: Tx, id: number, version: number) {
  const [row] = await tx.select().from(subnets).where(eq(subnets.id, id)).for('update');
  if (!row) throw new AppError('NOT_FOUND');
  if (row.version !== version) throw new AppError('VERSION_CONFLICT');
}

export function updateSubnet(
  db: Db,
  req: FastifyRequest,
  id: number,
  { version, ...fields }: z.output<typeof updateSubnetRequest>,
) {
  const values = subnetValues(fields);
  return db.transaction(async (tx) => {
    await lockSubnet(tx, id, version);
    const before = await subnetSnapshot(tx, id);
    await tx
      .update(subnets)
      .set({ ...values, version: version + 1 })
      .where(eq(subnets.id, id));
    const changed = diff(before, await subnetSnapshot(tx, id));
    if (changed)
      await writeAudit(tx, req, {
        action: 'SUBNET_UPDATE',
        entityType: 'subnet',
        entityId: id,
        ...changed,
      });
  });
}

export function deleteSubnet(db: Db, req: FastifyRequest, id: number, version: number) {
  return db.transaction(async (tx) => {
    await lockSubnet(tx, id, version);
    const [used] = await tx
      .select({ n: count() })
      .from(ipAddresses)
      .where(eq(ipAddresses.subnetId, id));
    if (used?.n) throw new AppError('NETWORK_IN_USE');
    const before = await subnetSnapshot(tx, id);
    await tx.delete(subnets).where(eq(subnets.id, id));
    await writeAudit(tx, req, {
      action: 'SUBNET_DELETE',
      entityType: 'subnet',
      entityId: id,
      before,
    });
  });
}

// ── IP 할당·변경·반납 ──

const addressIs = (column: typeof ipAddresses.address | typeof ipEvents.address, value: string) =>
  sql`${column} = ${value}::inet`;

async function findIp(db: Reader, where: SQL | undefined) {
  const [row] = await selectIps(db).where(where);
  return row ?? null;
}

export async function getAddress(
  db: Db,
  viewer: Parameters<typeof visibleTickets>[0],
  address: string,
) {
  const ip = await findIp(db, addressIs(ipAddresses.address, address));
  const events = await db
    .select({
      id: ipEvents.id,
      action: ipEvents.action,
      actorName: users.name,
      before: sql<Record<string, unknown> | null>`${ipEvents.before}`,
      after: sql<Record<string, unknown> | null>`${ipEvents.after}`,
      createdAt: ipEvents.createdAt,
      ticketNo: tickets.ticketNo,
    })
    .from(ipEvents)
    .innerJoin(users, eq(users.id, ipEvents.actorId))
    // 볼 수 없는 민감 요청은 번호도 알리지 않는다. 이력은 그대로 보인다.
    .leftJoin(tickets, and(eq(tickets.id, ipEvents.ticketId), visibleTickets(viewer)))
    .where(addressIs(ipEvents.address, address))
    .orderBy(desc(ipEvents.id))
    .limit(200);
  return { address, ip, events };
}

async function ipSnapshot(tx: Tx, id: number) {
  const ip = await findIp(tx, eq(ipAddresses.id, id));
  if (!ip) throw new AppError('NOT_FOUND');
  return {
    status: ip.status,
    asset: ip.assetTag,
    user: ip.employeeName && `${ip.employeeName} (${ip.employeeNo})`,
    hostname: ip.hostname,
    macAddress: ip.macAddress,
    purpose: ip.purpose,
    note: ip.note,
  };
}

const DUPLICATE: readonly (ErrorCode | undefined)[] = ['IP_TAKEN', 'MAC_TAKEN'];

/**
 * 중복은 DB 제약이 막는다. 막힌 시도는 대시보드의 '중복 IP 경고'가 되므로,
 * 되돌려진 트랜잭션 밖에서 따로 남긴다.
 */
async function recordingDuplicates<T>(
  db: Db,
  req: FastifyRequest,
  attempt: { address: string; macAddress: string | null },
  run: () => Promise<T>,
) {
  try {
    return await run();
  } catch (err) {
    const code = CONSTRAINT_ERRORS[dbError(err).constraint ?? ''];
    if (code && DUPLICATE.includes(code))
      await writeAudit(db, req, {
        action: 'IP_DUPLICATE_BLOCKED',
        entityType: 'ip',
        entityId: attempt.address,
        after: { ...attempt, reason: code },
      });
    throw err;
  }
}

const ipValues = (f: z.output<typeof ipFields>) => {
  if (f.status === 'ASSIGNED' && !f.assetId && !f.employeeId && !f.hostname && !f.purpose)
    throw new AppError('IP_NEEDS_TARGET');
  return {
    status: f.status,
    hostname: f.hostname ?? null,
    macAddress: f.macAddress,
    assetId: f.assetId ?? null,
    ownerEmployeeId: f.employeeId ?? null,
    purpose: f.purpose ?? null,
    note: f.note ?? null,
  };
};

async function ticketIdOf(tx: Tx, ticketNo: string | null | undefined) {
  if (!ticketNo) return null;
  const [ticket] = await tx
    .select({ id: tickets.id })
    .from(tickets)
    .where(eq(tickets.ticketNo, ticketNo.toUpperCase()));
  if (!ticket) throw new AppError('INVALID_REFERENCE');
  return ticket.id;
}

type Snapshot = Awaited<ReturnType<typeof ipSnapshot>>;

/** 주소별 이력(ip_events)과 감사 로그를 함께 남긴다. */
async function recordIp(
  tx: Tx,
  req: FastifyRequest,
  userId: number,
  entry: {
    action: (typeof ipEvents.$inferInsert)['action'];
    /** 반납하면 행이 사라지므로 NULL */
    id: number | null;
    address: string;
    before?: Partial<Snapshot>;
    after?: Partial<Snapshot>;
    ticketNo?: string | null;
  },
) {
  const { action, id, address, before, after, ticketNo } = entry;
  await tx.insert(ipEvents).values({
    ipAddressId: id,
    address,
    action,
    before,
    after,
    actorId: userId,
    ticketId: await ticketIdOf(tx, ticketNo),
  });
  await writeAudit(tx, req, {
    action: `IP_${action}`,
    entityType: 'ip',
    entityId: address,
    before,
    after,
  });
}

export function createIp(
  db: Db,
  req: FastifyRequest,
  userId: number,
  { address, ...fields }: z.output<typeof createIpRequest>,
) {
  const values = ipValues(fields);
  return recordingDuplicates(db, req, { address, macAddress: values.macAddress }, () =>
    db.transaction(async (tx) => {
      const [subnet] = await tx
        .select({ id: subnets.id })
        .from(subnets)
        .where(sql`${subnets.cidr} >>= ${address}::inet`)
        .for('share'); // 등록하는 사이에 서브넷이 지워지거나 범위가 바뀌지 않게 한다.
      if (!subnet) throw new AppError('IP_NO_SUBNET');
      const [row] = await tx
        .insert(ipAddresses)
        .values({ ...values, subnetId: subnet.id, address })
        .returning({ id: ipAddresses.id });
      if (!row) throw new Error('IP를 저장하지 못했습니다.');
      await recordIp(tx, req, userId, {
        action: values.status === 'ASSIGNED' ? 'ASSIGN' : 'RESERVE',
        id: row.id,
        address,
        after: await ipSnapshot(tx, row.id),
        ticketNo: fields.ticketNo,
      });
      return row;
    }),
  );
}

async function lockIp(tx: Tx, id: number, version: number) {
  const [row] = await tx
    .select({ address: ipText, version: ipAddresses.version })
    .from(ipAddresses)
    .where(eq(ipAddresses.id, id))
    .for('update');
  if (!row) throw new AppError('NOT_FOUND');
  if (row.version !== version) throw new AppError('VERSION_CONFLICT');
  return row.address;
}

export async function updateIp(
  db: Db,
  req: FastifyRequest,
  userId: number,
  id: number,
  { version, ticketNo, ...fields }: z.output<typeof updateIpRequest>,
) {
  const values = ipValues(fields);
  const target = await findIp(db, eq(ipAddresses.id, id));
  if (!target) throw new AppError('NOT_FOUND');
  await recordingDuplicates(
    db,
    req,
    { address: target.address, macAddress: values.macAddress },
    () =>
      db.transaction(async (tx) => {
        const address = await lockIp(tx, id, version);
        const before = await ipSnapshot(tx, id);
        await tx
          .update(ipAddresses)
          .set({ ...values, version: version + 1 })
          .where(eq(ipAddresses.id, id));
        const changed = diff(before, await ipSnapshot(tx, id));
        if (changed)
          await recordIp(tx, req, userId, { action: 'CHANGE', id, address, ...changed, ticketNo });
      }),
  );
}

/** 반납 = 대장에서 삭제(미할당). 이력은 주소로 계속 조회된다. */
export function releaseIp(
  db: Db,
  req: FastifyRequest,
  userId: number,
  id: number,
  { version, note, ticketNo }: z.output<typeof releaseIpRequest>,
) {
  return db.transaction(async (tx) => {
    const address = await lockIp(tx, id, version);
    const before = await ipSnapshot(tx, id);
    await tx.delete(ipAddresses).where(eq(ipAddresses.id, id));
    await recordIp(tx, req, userId, {
      action: 'RELEASE',
      id: null,
      address,
      before,
      after: note ? { note } : undefined,
      ticketNo,
    });
  });
}
