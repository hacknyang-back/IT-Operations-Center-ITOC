import {
  type AuditAction,
  type assetFields,
  type AssetFilter,
  type AssetListQuery,
  ASSET_STATUSES,
  ASSET_TYPES,
  type assetStatusRequest,
  type AssetStatus,
  type assignAssetRequest,
  type importRequest,
  LABELS,
  type Locale,
  NETWORK_TYPES,
  type returnAssetRequest,
  type updateAssetRequest,
  WARRANTY_SOON_DAYS,
} from '@itoc/shared';
import { and, asc, count, desc, eq, gt, ilike, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import {
  assetAssignments,
  assets,
  departments,
  employees,
  locations,
  networkDeviceDetails,
  users,
} from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { ledgerCsv } from '../../lib/export.ts';
import { AppError } from '../../lib/errors.ts';
import { changesOf, diff } from '../../lib/history.ts';
import { isDay, readLabel, readTable, runImport, startImport } from '../directory/import.ts';
import { likePattern } from '../tickets/filter.ts';
import { ipsOfAssets, locationLabel } from '../tickets/queries.ts';
import type { Tx } from '../tickets/service.ts';

const today = sql`(now() AT TIME ZONE 'Asia/Seoul')::date`;

/** 목록·내보내기·대시보드 집계가 같은 조건을 쓴다. */
export function assetConditions(f: AssetFilter): SQL | undefined {
  return and(
    f.q
      ? or(
          ...[
            assets.assetTag,
            assets.model,
            assets.manufacturer,
            assets.serialNo,
            assets.hostname,
            employees.name,
            employees.employeeNo,
          ].map((column) => ilike(column, likePattern(f.q ?? ''))),
        )
      : undefined,
    f.type && eq(assets.type, f.type),
    f.status && eq(assets.status, f.status),
    f.departmentId ? eq(assets.departmentId, f.departmentId) : undefined,
    f.locationId ? eq(assets.locationId, f.locationId) : undefined,
    f.employeeId ? eq(assets.currentEmployeeId, f.employeeId) : undefined,
    f.warrantySoon
      ? and(
          ne(assets.status, 'RETIRED'),
          sql`${assets.warrantyUntil} BETWEEN ${today} AND ${today} + ${WARRANTY_SOON_DAYS}::int`,
        )
      : undefined,
  );
}

const columns = {
  id: assets.id,
  assetTag: assets.assetTag,
  type: assets.type,
  manufacturer: assets.manufacturer,
  model: assets.model,
  serialNo: assets.serialNo,
  hostname: assets.hostname,
  status: assets.status,
  employeeId: assets.currentEmployeeId,
  employeeNo: employees.employeeNo,
  employeeName: employees.name,
  departmentName: departments.name,
  location: locationLabel,
  building: locations.building,
  floor: locations.floor,
  room: locations.room,
  acquiredOn: assets.acquiredOn,
  warrantyUntil: assets.warrantyUntil,
  notes: assets.notes,
};

const selectAssets = (db: Pick<Db, 'select'>) =>
  db
    .select(columns)
    .from(assets)
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .leftJoin(departments, eq(departments.id, assets.departmentId))
    .leftJoin(locations, eq(locations.id, assets.locationId))
    .$dynamic();

export async function listAssets(db: Pick<Db, 'select'>, query: AssetListQuery) {
  const where = assetConditions(query);
  const [total] = await db
    .select({ n: count() })
    .from(assets)
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .where(where);
  const order = {
    tag: [asc(assets.assetTag)],
    newest: [desc(assets.createdAt)],
    warranty: [sql`${assets.warrantyUntil} ASC NULLS LAST`],
  }[query.sort];
  const items = await selectAssets(db)
    .where(where)
    .orderBy(...order, asc(assets.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: total?.n ?? 0 };
}

const manager = alias(users, 'manager');

async function getDetail(db: Pick<Db, 'select'>, assetId: number) {
  const [row] = await db
    .select({
      ...columns,
      version: assets.version,
      departmentId: assets.departmentId,
      locationId: assets.locationId,
      retiredOn: assets.retiredOn,
      specs: assets.specs,
      role: networkDeviceDetails.role,
      firmware: networkDeviceDetails.firmware,
      rackPosition: networkDeviceDetails.rackPosition,
      managerId: networkDeviceDetails.managerId,
      managerName: manager.name,
    })
    .from(assets)
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .leftJoin(departments, eq(departments.id, assets.departmentId))
    .leftJoin(locations, eq(locations.id, assets.locationId))
    .leftJoin(networkDeviceDetails, eq(networkDeviceDetails.assetId, assets.id))
    .leftJoin(manager, eq(manager.id, networkDeviceDetails.managerId))
    .where(eq(assets.id, assetId));
  if (!row) throw new AppError('NOT_FOUND');
  const { role, firmware, rackPosition, managerId, managerName, ...asset } = row;
  return {
    ...asset,
    network: role === null ? null : { role, firmware, rackPosition, managerId, managerName },
  };
}

export async function getAsset(db: Db, assetId: number) {
  const asset = await getDetail(db, assetId);
  const assignedBy = alias(users, 'assigned_by');
  const returnedBy = alias(users, 'returned_by');
  const assignments = await db
    .select({
      id: assetAssignments.id,
      employeeNo: employees.employeeNo,
      employeeName: employees.name,
      departmentName: departments.name,
      location: locationLabel,
      assignedAt: assetAssignments.assignedAt,
      returnedAt: assetAssignments.returnedAt,
      assignedByName: assignedBy.name,
      returnedByName: returnedBy.name,
      note: assetAssignments.note,
    })
    .from(assetAssignments)
    .innerJoin(assignedBy, eq(assignedBy.id, assetAssignments.assignedBy))
    .leftJoin(returnedBy, eq(returnedBy.id, assetAssignments.returnedBy))
    .leftJoin(employees, eq(employees.id, assetAssignments.employeeId))
    .leftJoin(departments, eq(departments.id, assetAssignments.departmentId))
    .leftJoin(locations, eq(locations.id, assetAssignments.locationId))
    .where(eq(assetAssignments.assetId, assetId))
    .orderBy(desc(assetAssignments.assignedAt), desc(assetAssignments.id));
  return {
    ...asset,
    ips: await ipsOfAssets(db, [assetId]),
    assignments,
    changes: await changesOf(db, 'asset', assetId),
  };
}

/** 감사 로그에 남길 값. id 대신 그때의 이름을 남겨 나중에도 읽을 수 있게 한다. */
async function snapshot(tx: Tx, assetId: number) {
  const a = await getDetail(tx, assetId);
  return {
    assetTag: a.assetTag,
    type: a.type,
    manufacturer: a.manufacturer,
    model: a.model,
    serialNo: a.serialNo,
    hostname: a.hostname,
    status: a.status,
    user: a.employeeName && `${a.employeeName} (${a.employeeNo})`,
    department: a.departmentName,
    location: a.location,
    acquiredOn: a.acquiredOn,
    warrantyUntil: a.warrantyUntil,
    retiredOn: a.retiredOn,
    notes: a.notes,
    ...Object.fromEntries(Object.entries(a.specs).map(([k, v]) => [`specs.${k}`, v])),
    role: a.network?.role ?? null,
    firmware: a.network?.firmware ?? null,
    rackPosition: a.network?.rackPosition ?? null,
    manager: a.network?.managerName ?? null,
  };
}

/** 잠금 → 버전 확인 → 변경 → 감사 로그를 한 트랜잭션에서 처리한다. */
function changeAsset(
  db: Db,
  req: FastifyRequest,
  assetId: number,
  version: number,
  action: AuditAction,
  apply: (
    tx: Tx,
    asset: typeof assets.$inferSelect,
  ) => Promise<Partial<typeof assets.$inferInsert>>,
  note?: string | null,
) {
  return db.transaction(async (tx) => {
    const [asset] = await tx.select().from(assets).where(eq(assets.id, assetId)).for('update');
    if (!asset) throw new AppError('NOT_FOUND');
    if (asset.version !== version) throw new AppError('VERSION_CONFLICT');
    const before = await snapshot(tx, assetId);
    const values = await apply(tx, asset);
    await tx
      .update(assets)
      .set({ ...values, version: version + 1 })
      .where(eq(assets.id, assetId));
    const changed = diff(before, await snapshot(tx, assetId));
    if (changed)
      await writeAudit(tx, req, {
        action,
        entityType: 'asset',
        entityId: assetId,
        before: changed.before,
        after: note ? { ...changed.after, note } : changed.after,
      });
  });
}

type Fields = z.output<typeof assetFields>;

async function saveNetwork(tx: Tx, assetId: number, { type, network }: Fields) {
  if (!network || !NETWORK_TYPES.includes(type)) {
    await tx.delete(networkDeviceDetails).where(eq(networkDeviceDetails.assetId, assetId));
    return;
  }
  // 비운 칸은 undefined로 오는데, 그대로 두면 이전 값이 남는다.
  const values = {
    role: network.role,
    firmware: network.firmware ?? null,
    rackPosition: network.rackPosition ?? null,
    managerId: network.managerId ?? null,
  };
  await tx
    .insert(networkDeviceDetails)
    .values({ assetId, ...values })
    .onConflictDoUpdate({ target: networkDeviceDetails.assetId, set: values });
}

/** 비운 칸은 NULL로 저장한다. */
const assetValues = (f: Fields) => ({
  assetTag: f.assetTag,
  type: f.type,
  manufacturer: f.manufacturer,
  model: f.model,
  serialNo: f.serialNo ?? null,
  hostname: f.hostname ?? null,
  departmentId: f.departmentId ?? null,
  locationId: f.locationId ?? null,
  acquiredOn: f.acquiredOn,
  warrantyUntil: f.warrantyUntil,
  notes: f.notes ?? null,
  specs: f.specs,
});

export function createAsset(db: Db, req: FastifyRequest, fields: Fields) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(assets).values(assetValues(fields)).returning({ id: assets.id });
    if (!row) throw new Error('장비를 저장하지 못했습니다.');
    await saveNetwork(tx, row.id, fields);
    const created = diff({}, await snapshot(tx, row.id));
    await writeAudit(tx, req, {
      action: 'ASSET_CREATE',
      entityType: 'asset',
      entityId: row.id,
      after: created?.after,
    });
    return row;
  });
}

export const updateAsset = (
  db: Db,
  req: FastifyRequest,
  assetId: number,
  { version, ...fields }: z.output<typeof updateAssetRequest>,
) =>
  changeAsset(db, req, assetId, version, 'ASSET_UPDATE', async (tx) => {
    await saveNetwork(tx, assetId, fields);
    return assetValues(fields);
  });

const openAssignment = (assetId: number) =>
  and(eq(assetAssignments.assetId, assetId), isNull(assetAssignments.returnedAt));

export const assignAsset = (
  db: Db,
  req: FastifyRequest,
  userId: number,
  assetId: number,
  body: z.output<typeof assignAssetRequest>,
) =>
  changeAsset(
    db,
    req,
    assetId,
    body.version,
    'ASSET_ASSIGN',
    async (tx, asset) => {
      if (!['SPARE', 'IN_USE'].includes(asset.status)) throw new AppError('ASSET_NOT_AVAILABLE');
      const [employee] = body.employeeId
        ? await tx
            .select()
            .from(employees)
            .where(and(eq(employees.id, body.employeeId), eq(employees.isActive, true)))
        : [];
      if (body.employeeId && !employee) throw new AppError('INVALID_REFERENCE');
      const place = {
        departmentId: body.departmentId ?? employee?.departmentId ?? null,
        locationId: body.locationId ?? employee?.locationId ?? null,
      };
      // 열린 지급 이력이 이미 있으면 부분 유니크 인덱스가 막는다(ASSET_ALREADY_ASSIGNED).
      await tx.insert(assetAssignments).values({
        assetId,
        employeeId: employee?.id,
        ...place,
        assignedAt: new Date(),
        assignedBy: userId,
        note: body.note,
      });
      return { status: 'IN_USE', currentEmployeeId: employee?.id ?? null, ...place };
    },
    body.note,
  );

const retiredOn = (status: AssetStatus) => (status === 'RETIRED' ? today : null);

export const returnAsset = (
  db: Db,
  req: FastifyRequest,
  userId: number,
  assetId: number,
  body: z.output<typeof returnAssetRequest>,
) =>
  changeAsset(
    db,
    req,
    assetId,
    body.version,
    'ASSET_RETURN',
    async (tx, asset) => {
      const closed = await tx
        .update(assetAssignments)
        .set({ returnedAt: new Date(), returnedBy: userId })
        .where(openAssignment(assetId))
        .returning();
      if (closed.length === 0) throw new AppError('ASSET_NOT_ASSIGNED');
      return {
        status: body.status,
        currentEmployeeId: null,
        locationId: body.locationId ?? asset.locationId,
        retiredOn: retiredOn(body.status) as unknown as string | null,
      };
    },
    body.note,
  );

export const setAssetStatus = (
  db: Db,
  req: FastifyRequest,
  assetId: number,
  body: z.output<typeof assetStatusRequest>,
) =>
  changeAsset(
    db,
    req,
    assetId,
    body.version,
    'ASSET_STATUS',
    async (tx) => {
      // 수리·분실은 지급된 채로도 생기지만, 예비·폐기는 먼저 회수해야 사용자 정보가 맞는다.
      if (body.status === 'SPARE' || body.status === 'RETIRED') {
        const open = await tx
          .select({ id: assetAssignments.id })
          .from(assetAssignments)
          .where(openAssignment(assetId));
        if (open.length > 0) throw new AppError('ASSET_ALREADY_ASSIGNED');
      }
      return {
        status: body.status,
        retiredOn: retiredOn(body.status) as unknown as string | null,
      };
    },
    body.reason,
  );

const CSV_COLUMNS = [
  'assetTag',
  'type',
  'manufacturer',
  'model',
  'serialNo',
  'hostname',
  'status',
  'employeeNo',
  'employeeName',
  'department',
  'building',
  'floor',
  'room',
  'acquiredOn',
  'warrantyUntil',
  'notes',
] as const;

export async function exportAssets(db: Db, filter: AssetFilter, locale: Locale) {
  const label = LABELS[locale];
  return ledgerCsv(
    db,
    CSV_COLUMNS.map((c) => label.assetColumn[c]),
    (tx, after, limit) =>
      selectAssets(tx)
        .where(
          and(
            assetConditions(filter),
            after === undefined ? undefined : gt(assets.assetTag, after),
          ),
        )
        .orderBy(assets.assetTag)
        .limit(limit),
    (r) => r.assetTag,
    (r) => [
      r.assetTag,
      label.assetType[r.type],
      r.manufacturer,
      r.model,
      r.serialNo,
      r.hostname,
      label.assetStatus[r.status],
      r.employeeNo,
      r.employeeName,
      r.departmentName,
      r.building,
      r.floor,
      r.room,
      r.acquiredOn,
      r.warrantyUntil,
      r.notes,
    ],
  );
}

const MAX_LENGTH = {
  assetTag: 50,
  manufacturer: 100,
  model: 100,
  serialNo: 100,
  hostname: 100,
  notes: 2000,
} as const;

export function importAssets(
  db: Db,
  req: FastifyRequest,
  userId: number,
  { csv, commit }: z.output<typeof importRequest>,
) {
  const rows = readTable(csv, 'assetColumn', ['assetTag', 'type', 'manufacturer', 'model']);
  return runImport(
    (fn) => db.transaction(fn),
    async (tx) => {
      const io = await startImport(tx);
      const existing = await tx
        .select({ tag: assets.assetTag, maker: assets.manufacturer, serial: assets.serialNo })
        .from(assets);
      const tags = new Set(existing.map((a) => a.tag.toLowerCase()));
      const serialKey = (maker: string, serial: string) => `${maker}\n${serial}`.toLowerCase();
      const serials = new Set(existing.map((a) => a.serial && serialKey(a.maker, a.serial)));
      const people = new Map(
        (
          await tx
            .select({ id: employees.id, no: employees.employeeNo })
            .from(employees)
            .where(eq(employees.isActive, true))
        ).map((e) => [e.no.toLowerCase(), e.id] as const),
      );
      const uniqueTag = io.unique();
      const uniqueSerial = io.unique();
      const values: (typeof assets.$inferInsert)[] = [];
      for (const row of rows) {
        const { line } = row;
        for (const key of ['assetTag', 'type', 'manufacturer', 'model'] as const)
          if (!row[key]) io.problem(line, key, 'REQUIRED');
        for (const [key, max] of Object.entries(MAX_LENGTH)) {
          const value = row[key as keyof typeof MAX_LENGTH];
          if (value.length > max) io.problem(line, key, 'INVALID', value.slice(0, 50));
        }
        if (row.assetTag) {
          if (tags.has(row.assetTag.toLowerCase()))
            io.problem(line, 'assetTag', 'TAKEN', row.assetTag);
          else uniqueTag(line, 'assetTag', row.assetTag);
        }
        if (row.serialNo) {
          const serial = serialKey(row.manufacturer, row.serialNo);
          if (serials.has(serial)) io.problem(line, 'serialNo', 'TAKEN', row.serialNo);
          else uniqueSerial(line, 'serialNo', serial);
        }
        const type = readLabel('assetType', ASSET_TYPES, row.type);
        if (row.type && !type) io.problem(line, 'type', 'INVALID', row.type);
        for (const key of ['acquiredOn', 'warrantyUntil'] as const)
          if (row[key] && !isDay(row[key])) io.problem(line, key, 'INVALID', row[key]);
        const employeeId = row.employeeNo ? people.get(row.employeeNo.toLowerCase()) : null;
        if (employeeId === undefined) io.problem(line, 'employeeNo', 'NOT_FOUND', row.employeeNo);
        const status = row.status
          ? readLabel('assetStatus', ASSET_STATUSES, row.status)
          : employeeId
            ? 'IN_USE'
            : 'SPARE';
        // 사용자가 있는데 예비·폐기면 어느 쪽이 맞는지 알 수 없다.
        if (!status || (employeeId && ['SPARE', 'RETIRED'].includes(status)))
          io.problem(line, 'status', 'INVALID', row.status);
        values.push({
          assetTag: row.assetTag,
          type: type ?? 'OTHER',
          manufacturer: row.manufacturer,
          model: row.model,
          serialNo: row.serialNo || null,
          hostname: row.hostname || null,
          status: status ?? 'SPARE',
          currentEmployeeId: employeeId ?? null,
          departmentId: await io.departmentId(row.department),
          locationId: await io.locationId(line, row),
          acquiredOn: row.acquiredOn || null,
          warrantyUntil: row.warrantyUntil || null,
          notes: row.notes || null,
        });
      }
      const result = io.result(rows.length, commit);
      if (result.committed) {
        const saved = await tx.insert(assets).values(values).returning();
        const assigned = saved.filter((a) => a.currentEmployeeId);
        if (assigned.length > 0)
          await tx.insert(assetAssignments).values(
            assigned.map((a) => ({
              assetId: a.id,
              employeeId: a.currentEmployeeId,
              departmentId: a.departmentId,
              locationId: a.locationId,
              // 실제 지급일은 파일에 없으므로 대장에 올린 시각으로 시작한다.
              assignedAt: a.createdAt,
              assignedBy: userId,
              note: 'CSV',
            })),
          );
        await writeAudit(tx, req, {
          action: 'ASSET_IMPORT',
          after: { rows: rows.length, assetTags: saved.map((a) => a.assetTag) },
        });
      }
      return result;
    },
  );
}
