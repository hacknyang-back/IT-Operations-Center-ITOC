import {
  type createSeatRequest,
  type Seat,
  SEAT_COLUMNS,
  SEAT_ROWS,
  type SeatMap,
  type updateSeatRequest,
} from '@itoc/shared';
import { and, asc, eq, inArray, isNull, ne, notInArray, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { assets, departments, employees, locations, seats } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { diff } from '../../lib/history.ts';
import { lockKey } from '../../lib/locks.ts';
import { ipsOfAssets, locationLabel } from '../tickets/queries.ts';
import type { Tx } from '../tickets/service.ts';

const GONE = ['RETIRED', 'LOST'] as const;

/**
 * 모든 구역의 자리와 거기 있는 직원·장비·IP. 자리에는 직원과 놓인 장비만 저장하고 나머지는 대장에서 읽는다.
 * shortcut: 한 번에 모두 보내고 화면에서 찾는다. 자리가 2,000개를 넘으면 구역별로 나눠 보낸다.
 */
export async function seatMap(db: Db): Promise<SeatMap> {
  const areas = await db
    .select({
      id: locations.id,
      building: locations.building,
      floor: locations.floor,
      room: locations.room,
      unseated:
        sql<number>`(SELECT count(*) FROM ${employees} e WHERE e.location_id = ${locations.id}
        AND e.is_active AND NOT EXISTS (SELECT 1 FROM ${seats} s WHERE s.employee_id = e.id))`.mapWith(
          Number,
        ),
    })
    .from(locations)
    .orderBy(locations.building, locations.floor, locations.room);
  const rows = await db
    .select({
      id: seats.id,
      locationId: seats.locationId,
      label: seats.label,
      x: seats.x,
      y: seats.y,
      version: seats.version,
      assetId: seats.assetId,
      employeeId: employees.id,
      employeeNo: employees.employeeNo,
      name: employees.name,
      departmentName: departments.name,
    })
    .from(seats)
    .leftJoin(employees, eq(employees.id, seats.employeeId))
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .orderBy(seats.locationId, seats.y, seats.x);
  const devices = await db
    .select({
      id: assets.id,
      assetTag: assets.assetTag,
      type: assets.type,
      model: assets.model,
      hostname: assets.hostname,
      seatId: seats.id,
    })
    .from(seats)
    .innerJoin(
      assets,
      or(eq(assets.id, seats.assetId), eq(assets.currentEmployeeId, seats.employeeId)),
    )
    .where(notInArray(assets.status, [...GONE]))
    .orderBy(assets.type, assets.assetTag);
  const ips = devices.length
    ? await ipsOfAssets(
        db,
        devices.map((d) => d.id),
      )
    : [];
  const ipsBy = Map.groupBy(ips, (ip) => ip.assetId);
  const devicesBy = Map.groupBy(devices, (d) => d.seatId);
  return {
    areas,
    seats: rows.map(({ employeeId, employeeNo, name, departmentName, ...row }): Seat => ({
      ...row,
      employee:
        employeeId === null || employeeNo === null || name === null
          ? null
          : { id: employeeId, employeeNo, name, departmentName },
      devices: (devicesBy.get(row.id) ?? []).map((device) => ({
        ...device,
        ips: (ipsBy.get(device.id) ?? []).map((ip) => ip.address),
      })),
    })),
  };
}

/** 감사 로그에 남길 값. 번호 대신 사람이 알아보는 이름을 적는다. */
async function snapshot(tx: Tx, seatId: number) {
  const [row] = await tx
    .select({
      label: seats.label,
      location: locationLabel,
      x: seats.x,
      y: seats.y,
      employee: employees.name,
      asset: assets.assetTag,
    })
    .from(seats)
    .innerJoin(locations, eq(locations.id, seats.locationId))
    .leftJoin(employees, eq(employees.id, seats.employeeId))
    .leftJoin(assets, eq(assets.id, seats.assetId))
    .where(eq(seats.id, seatId));
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}

async function audited(
  tx: Tx,
  req: FastifyRequest,
  seatId: number,
  change: () => Promise<unknown>,
) {
  const before = await snapshot(tx, seatId);
  await change();
  const changed = diff(before, await snapshot(tx, seatId));
  if (changed)
    await writeAudit(tx, req, {
      action: 'SEAT_UPDATE',
      entityType: 'seat',
      entityId: seatId,
      ...changed,
    });
}

/** 배치도를 고치는 일을 한 줄로 세운다. 서로의 자리로 옮기는 두 저장이 교착하지 않는다. */
const lockSeats = (tx: Tx) => lockKey(tx, 'seats');

async function lockSeat(tx: Tx, seatId: number, version: number) {
  await lockSeats(tx);
  const [seat] = await tx.select().from(seats).where(eq(seats.id, seatId));
  if (!seat) throw new AppError('NOT_FOUND');
  if (seat.version !== version) throw new AppError('VERSION_CONFLICT');
  return seat;
}

export function createSeat(db: Db, req: FastifyRequest, body: z.output<typeof createSeatRequest>) {
  return db.transaction(async (tx) => {
    await lockSeats(tx);
    const [seat] = await tx.insert(seats).values(body).returning({ id: seats.id });
    if (!seat) throw new Error('자리를 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'SEAT_CREATE',
      entityType: 'seat',
      entityId: seat.id,
      after: await snapshot(tx, seat.id),
    });
    return seat;
  });
}

/** 다른 자리에 있던 직원이나 장비를 고르면 그 자리를 비우고 옮긴다. */
export function updateSeat(
  db: Db,
  req: FastifyRequest,
  seatId: number,
  { version, ...values }: z.output<typeof updateSeatRequest>,
) {
  return db.transaction(async (tx) => {
    const seat = await lockSeat(tx, seatId, version);
    if (values.assetId !== null && values.assetId !== seat.assetId) {
      // 직원에게 지급한 장비는 그 직원의 자리에 저절로 보인다.
      const [asset] = await tx
        .select({ id: assets.id })
        .from(assets)
        .where(
          and(
            eq(assets.id, values.assetId),
            isNull(assets.currentEmployeeId),
            notInArray(assets.status, [...GONE]),
          ),
        );
      if (!asset) throw new AppError('INVALID_REFERENCE');
    }
    await vacate(tx, req, seatId, { employeeId: values.employeeId, assetId: values.assetId });
    await audited(tx, req, seatId, () =>
      tx
        .update(seats)
        .set({ ...values, version: version + 1 })
        .where(eq(seats.id, seatId)),
    );
    if (values.employeeId !== null && values.employeeId !== seat.employeeId)
      await moveEmployee(tx, req, values.employeeId, seat.locationId);
  });
}

async function vacate(
  tx: Tx,
  req: FastifyRequest,
  except: number,
  { employeeId, assetId }: { employeeId: number | null; assetId: number | null },
) {
  const others = await tx
    .select()
    .from(seats)
    .where(
      and(
        ne(seats.id, except),
        or(
          employeeId === null ? undefined : eq(seats.employeeId, employeeId),
          assetId === null ? undefined : eq(seats.assetId, assetId),
        ) ?? sql`false`,
      ),
    );
  for (const other of others)
    await audited(tx, req, other.id, () =>
      tx
        .update(seats)
        .set({
          ...(other.employeeId === employeeId && { employeeId: null }),
          ...(other.assetId === assetId && { assetId: null }),
          version: other.version + 1,
        })
        .where(eq(seats.id, other.id)),
    );
}

/** 자리를 옮기면 직원 대장의 위치도 함께 바꾼다. 두 곳이 다르면 어느 쪽이 맞는지 알 수 없다. */
async function moveEmployee(tx: Tx, req: FastifyRequest, employeeId: number, locationId: number) {
  const [employee] = await tx
    .select({
      isActive: employees.isActive,
      locationId: employees.locationId,
      location: locationLabel,
    })
    .from(employees)
    .leftJoin(locations, eq(locations.id, employees.locationId))
    .where(eq(employees.id, employeeId))
    .for('update', { of: employees });
  if (!employee?.isActive) throw new AppError('INVALID_REFERENCE');
  if (employee.locationId === locationId) return;
  await tx
    .update(employees)
    .set({ locationId, version: sql`${employees.version} + 1` })
    .where(eq(employees.id, employeeId));
  const [place] = await tx
    .select({ location: locationLabel })
    .from(locations)
    .where(eq(locations.id, locationId));
  await writeAudit(tx, req, {
    action: 'EMPLOYEE_UPDATE',
    entityType: 'employee',
    entityId: employeeId,
    before: { location: employee.location },
    after: { location: place?.location ?? null },
  });
}

/** 대장에서 퇴사 처리하거나 위치를 옮긴 직원의 자리를 비운다. 직원을 고친 트랜잭션에서 부른다. */
export async function leaveSeat(
  tx: Tx,
  req: FastifyRequest,
  employeeId: number,
  stayAt: number | null,
) {
  await lockSeats(tx);
  const [seat] = await tx.select().from(seats).where(eq(seats.employeeId, employeeId));
  if (!seat || seat.locationId === stayAt) return;
  await audited(tx, req, seat.id, () =>
    tx
      .update(seats)
      .set({ employeeId: null, version: seat.version + 1 })
      .where(eq(seats.id, seat.id)),
  );
}

export function deleteSeat(db: Db, req: FastifyRequest, seatId: number, version: number) {
  return db.transaction(async (tx) => {
    await lockSeat(tx, seatId, version);
    const before = await snapshot(tx, seatId);
    await tx.delete(seats).where(eq(seats.id, seatId));
    await writeAudit(tx, req, {
      action: 'SEAT_DELETE',
      entityType: 'seat',
      entityId: seatId,
      before,
    });
  });
}

/** 이 구역 사람들 가운데 자리가 없는 이들을 빈 칸에 차례로 놓는다. 처음 배치도를 만들 때 쓴다. */
export function fillSeats(db: Db, req: FastifyRequest, locationId: number) {
  return db.transaction(async (tx) => {
    await lockSeats(tx);
    const existing = await tx.select().from(seats).where(eq(seats.locationId, locationId));
    const people = await tx
      .select({ id: employees.id })
      .from(employees)
      .leftJoin(seats, eq(seats.employeeId, employees.id))
      .where(
        and(eq(employees.locationId, locationId), eq(employees.isActive, true), isNull(seats.id)),
      )
      .orderBy(asc(employees.name), employees.id);
    const taken = new Set(existing.map((s) => `${s.x},${s.y}`));
    const labels = new Set(existing.map((s) => s.label));
    // 먼저 비어 있는 자리에 앉히고, 모자라면 새 자리를 만든다.
    const empty = existing.filter((s) => s.employeeId === null && s.assetId === null);
    const cells = Array.from({ length: SEAT_COLUMNS * SEAT_ROWS }, (_, i) => ({
      x: i % SEAT_COLUMNS,
      y: Math.floor(i / SEAT_COLUMNS),
    })).filter(({ x, y }) => !taken.has(`${x},${y}`));
    if (people.length > empty.length + cells.length) throw new AppError('SEAT_AREA_FULL');
    const values: (typeof seats.$inferInsert)[] = [];
    for (const { id: employeeId } of people) {
      const seat = empty.shift();
      if (seat) {
        await tx
          .update(seats)
          .set({ employeeId, version: seat.version + 1 })
          .where(eq(seats.id, seat.id));
        continue;
      }
      const cell = cells.shift();
      if (!cell) throw new AppError('SEAT_AREA_FULL');
      // 줄은 글자, 칸은 숫자. 같은 이름을 이미 쓰고 있으면 뒤에 번호를 붙인다.
      const base = `${String.fromCharCode(65 + cell.y)}-${cell.x + 1}`;
      let label = base;
      for (let n = 2; labels.has(label); n += 1) label = `${base}-${n}`;
      labels.add(label);
      values.push({ locationId, label, ...cell, employeeId });
    }
    if (values.length > 0) await tx.insert(seats).values(values);
    if (people.length > 0)
      await writeAudit(tx, req, {
        action: 'SEAT_FILL',
        entityType: 'location',
        entityId: locationId,
        after: { seated: people.length },
      });
    return { seated: people.length };
  });
}

/** 자리에 놓을 수 있는 장비: 사람에게 지급하지 않은 쓰는 중인 장비 */
export const placeableAssets = (db: Db) =>
  db
    .select({ id: assets.id, assetTag: assets.assetTag, type: assets.type, model: assets.model })
    .from(assets)
    .where(
      and(isNull(assets.currentEmployeeId), inArray(assets.status, ['IN_USE', 'SPARE', 'REPAIR'])),
    )
    .orderBy(assets.type, assets.assetTag);
