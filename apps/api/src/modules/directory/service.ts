import type {
  createEmployeeRequest,
  EmployeeListQuery,
  importRequest,
  Locale,
  renameDepartmentRequest,
  updateEmployeeRequest,
} from '@itoc/shared';
import { LABELS } from '@itoc/shared';
import { and, asc, count, eq, gt, ilike, or, type SQL } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { z } from 'zod';
import type { Db } from '../../db/client.ts';
import { assets, departments, employees, locations } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { ledgerCsv } from '../../lib/export.ts';
import { AppError } from '../../lib/errors.ts';
import { diff } from '../../lib/history.ts';
import { lockPlaces } from '../../lib/locks.ts';
import { leaveSeat, lockSeats } from '../seats/service.ts';
import { likePattern } from '../tickets/filter.ts';
import { locationLabel } from '../tickets/queries.ts';
import { clearIdentity, type Tx } from '../tickets/service.ts';
import { readTable, runImport, startImport } from './import.ts';

type Filter = Pick<EmployeeListQuery, 'q' | 'departmentId' | 'inactive'>;

const matches = ({ q, departmentId, inactive }: Filter): SQL | undefined =>
  and(
    eq(employees.isActive, !inactive),
    departmentId ? eq(employees.departmentId, departmentId) : undefined,
    q
      ? or(
          ...[employees.name, employees.employeeNo, employees.phone, departments.name].map((c) =>
            ilike(c, likePattern(q)),
          ),
        )
      : undefined,
  );

/** 사번·이름·부서로 찾기. 요청 등록과 장비 지급의 선택 목록이 쓴다. */
export const searchPeople = (db: Db, q: string) =>
  db
    .select({
      id: employees.id,
      employeeNo: employees.employeeNo,
      name: employees.name,
      departmentName: departments.name,
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(matches({ q }))
    .orderBy(employees.name, employees.id)
    .limit(20);

const selectEmployees = (db: Pick<Db, 'select'>) =>
  db
    .select({
      id: employees.id,
      employeeNo: employees.employeeNo,
      name: employees.name,
      phone: employees.phone,
      departmentId: employees.departmentId,
      departmentName: departments.name,
      locationId: employees.locationId,
      location: locationLabel,
      building: locations.building,
      floor: locations.floor,
      room: locations.room,
      isActive: employees.isActive,
      version: employees.version,
      assetCount: count(assets.id),
    })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .leftJoin(locations, eq(locations.id, employees.locationId))
    .leftJoin(assets, eq(assets.currentEmployeeId, employees.id))
    .groupBy(employees.id, departments.id, locations.id)
    .$dynamic();

export async function listEmployees(db: Pick<Db, 'select'>, query: EmployeeListQuery) {
  const where = matches(query);
  const [total] = await db
    .select({ n: count() })
    .from(employees)
    .leftJoin(departments, eq(departments.id, employees.departmentId))
    .where(where);
  const items = await selectEmployees(db)
    .where(where)
    .orderBy(asc(employees.name), employees.id)
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: total?.n ?? 0 };
}

export async function getEmployee(db: Pick<Db, 'select'>, employeeId: number) {
  const [row] = await selectEmployees(db).where(eq(employees.id, employeeId));
  if (!row) throw new AppError('NOT_FOUND');
  return row;
}

async function snapshot(tx: Tx, employeeId: number) {
  const { employeeNo, name, phone, departmentName, location, isActive } = await getEmployee(
    tx,
    employeeId,
  );
  return { employeeNo, name, phone, department: departmentName, location, isActive };
}

export function createEmployee(
  db: Db,
  req: FastifyRequest,
  body: z.output<typeof createEmployeeRequest>,
) {
  return db.transaction(async (tx) => {
    const [row] = await tx.insert(employees).values(body).returning({ id: employees.id });
    if (!row) throw new Error('직원을 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'EMPLOYEE_CREATE',
      entityType: 'employee',
      entityId: row.id,
      after: await snapshot(tx, row.id),
    });
    return row;
  });
}

export function updateEmployee(
  db: Db,
  req: FastifyRequest,
  employeeId: number,
  { version, ...fields }: z.output<typeof updateEmployeeRequest>,
) {
  return db.transaction(async (tx) => {
    // 자리를 고칠 때와 같은 순서(배치도 → 직원)로 잠가야 서로 기다리지 않는다.
    await lockSeats(tx);
    const [row] = await tx
      .select({ version: employees.version, locationId: employees.locationId })
      .from(employees)
      .where(eq(employees.id, employeeId))
      .for('update');
    if (!row) throw new AppError('NOT_FOUND');
    if (row.version !== version) throw new AppError('VERSION_CONFLICT');
    const before = await snapshot(tx, employeeId);
    await tx
      .update(employees)
      .set({ ...fields, version: version + 1 })
      .where(eq(employees.id, employeeId));
    if (before.isActive && !fields.isActive) await clearIdentity(tx, employeeId);
    const { isActive, locationId = row.locationId } = fields; // 보내지 않으면 위치는 그대로다.
    await leaveSeat(tx, req, employeeId, isActive ? locationId : null);
    const changed = diff(before, await snapshot(tx, employeeId));
    if (changed)
      await writeAudit(tx, req, {
        action: 'EMPLOYEE_UPDATE',
        entityType: 'employee',
        entityId: employeeId,
        ...changed,
      });
  });
}

const CSV_COLUMNS = [
  'employeeNo',
  'name',
  'phone',
  'department',
  'building',
  'floor',
  'room',
  'isActive',
] as const;

export async function exportEmployees(db: Db, filter: Filter, locale: Locale) {
  return ledgerCsv(
    db,
    CSV_COLUMNS.map((c) => LABELS[locale].employeeColumn[c]),
    (tx, after, limit) =>
      selectEmployees(tx)
        .where(
          and(matches(filter), after === undefined ? undefined : gt(employees.employeeNo, after)),
        )
        .orderBy(employees.employeeNo)
        .limit(limit),
    (r) => r.employeeNo,
    (r) => [
      r.employeeNo,
      r.name,
      r.phone,
      r.departmentName,
      r.building,
      r.floor,
      r.room,
      r.isActive ? 'Y' : 'N',
    ],
  );
}

export function importEmployees(
  db: Db,
  req: FastifyRequest,
  { csv, commit }: z.output<typeof importRequest>,
) {
  const rows = readTable(csv, 'employeeColumn', ['employeeNo', 'name']);
  return runImport(
    (fn) => db.transaction(fn),
    async (tx) => {
      const io = await startImport(tx);
      const taken = new Set(
        (await tx.select({ no: employees.employeeNo }).from(employees)).map((e) =>
          e.no.toLowerCase(),
        ),
      );
      const unique = io.unique();
      const values: (typeof employees.$inferInsert)[] = [];
      for (const row of rows) {
        const { line, employeeNo, name, phone } = row;
        if (!employeeNo) io.problem(line, 'employeeNo', 'REQUIRED');
        else if (employeeNo.length > 30) io.problem(line, 'employeeNo', 'INVALID', employeeNo);
        else if (taken.has(employeeNo.toLowerCase()))
          io.problem(line, 'employeeNo', 'TAKEN', employeeNo);
        else unique(line, 'employeeNo', employeeNo);
        if (!name) io.problem(line, 'name', 'REQUIRED');
        else if (name.length > 50) io.problem(line, 'name', 'INVALID', name);
        if (phone.length > 50) io.problem(line, 'phone', 'INVALID', phone);
        if (!['', 'y', 'n'].includes(row.isActive.toLowerCase()))
          io.problem(line, 'isActive', 'INVALID', row.isActive);
        values.push({
          employeeNo,
          name,
          phone: phone || null,
          departmentId: await io.departmentId(row.department),
          locationId: await io.locationId(line, row),
          isActive: row.isActive.toLowerCase() !== 'n',
        });
      }
      const result = io.result(rows.length, commit);
      if (result.committed) {
        await tx.insert(employees).values(values);
        await writeAudit(tx, req, { action: 'EMPLOYEE_IMPORT', after: { rows: rows.length } });
      }
      return result;
    },
  );
}

/** 부서 이름을 바꾸면 직원·장비·요청 화면에 모두 반영된다(요청은 접수 당시의 부서를 가리킨다). */
export async function renameDepartment(
  db: Db,
  req: FastifyRequest,
  departmentId: number,
  { name, from }: z.output<typeof renameDepartmentRequest>,
) {
  await db.transaction(async (tx) => {
    await lockPlaces(tx);
    const [row] = await tx
      .select()
      .from(departments)
      .where(eq(departments.id, departmentId))
      .for('update');
    if (!row) throw new AppError('NOT_FOUND');
    if (row.name !== from) throw new AppError('VERSION_CONFLICT');
    // code는 이름의 중복을 막는 데 쓴다. 시드의 부서는 별도 코드를 갖고 있어 이름도 확인한다.
    await assertNewDepartment(tx, name, departmentId);
    await tx
      .update(departments)
      .set({ name, ...(row.code === row.name && { code: name }) })
      .where(eq(departments.id, departmentId));
    await writeAudit(tx, req, {
      action: 'DEPARTMENT_UPDATE',
      entityType: 'department',
      entityId: departmentId,
      before: { name: row.name },
      after: { name },
    });
  });
}

/** 부르기 전에 lockPlaces로 잠근다. */
async function assertNewDepartment(tx: Tx, name: string, except = 0) {
  const [other] = await tx
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.name, name));
  if (other && other.id !== except) throw new AppError('NAME_TAKEN');
}

export function createDepartment(db: Db, req: FastifyRequest, name: string) {
  return db.transaction(async (tx) => {
    await lockPlaces(tx);
    await assertNewDepartment(tx, name);
    const [row] = await tx.insert(departments).values({ code: name, name }).returning();
    if (!row) throw new Error('부서를 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'DEPARTMENT_CREATE',
      entityType: 'department',
      entityId: row.id,
      after: { name },
    });
    return { id: row.id };
  });
}

export function createLocation(db: Db, req: FastifyRequest, values: typeof locations.$inferInsert) {
  return db.transaction(async (tx) => {
    await lockPlaces(tx);
    const [row] = await tx.insert(locations).values(values).returning();
    if (!row) throw new Error('위치를 저장하지 못했습니다.');
    await writeAudit(tx, req, {
      action: 'LOCATION_CREATE',
      entityType: 'location',
      entityId: row.id,
      after: values,
    });
    return { id: row.id };
  });
}
