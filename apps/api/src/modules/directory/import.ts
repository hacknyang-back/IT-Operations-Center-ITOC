import {
  IMPORT_MAX_ROWS,
  type ImportResult,
  LABELS,
  type IMPORT_PROBLEMS,
  type Locale,
} from '@itoc/shared';
import { departments, locations } from '../../db/schema.ts';
import { parseCsv, unescapeFormula } from '../../lib/csv.ts';
import { AppError } from '../../lib/errors.ts';
import { lockPlaces } from '../../lib/locks.ts';
import type { Tx } from '../tickets/service.ts';

type Section = 'assetColumn' | 'employeeColumn';
type Problem = ImportResult['problems'][number];
export type Row<K extends string> = { line: number } & Record<K, string>;

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** 첫 줄의 열 이름(키·한국어·영어)을 보고 값을 읽는다. 열 순서는 상관없다. */
export function readTable<S extends Section>(
  csv: string,
  section: S,
  required: readonly (keyof (typeof LABELS)['ko'][S] & string)[],
): Row<keyof (typeof LABELS)['ko'][S] & string>[] {
  type K = keyof (typeof LABELS)['ko'][S] & string;
  const [header, ...rows] = parseCsv(csv);
  const keys = Object.keys(LABELS.ko[section]) as K[];
  const position = new Map<K, number>();
  for (const key of keys) {
    const names = [key, ...(['ko', 'en'] as const).map((l) => String(LABELS[l][section][key]))];
    const at = header?.cells.findIndex((cell) => names.some((name) => same(name, cell))) ?? -1;
    if (at >= 0) position.set(key, at);
  }
  const missing = required.filter((key) => !position.has(key));
  if (missing.length > 0) throw new AppError('IMPORT_HEADER', { missing });
  if (rows.length > IMPORT_MAX_ROWS) throw new AppError('IMPORT_TOO_LARGE');
  return rows.map(({ line, cells }) => ({
    ...(Object.fromEntries(
      keys.map((key) => [key, unescapeFormula((cells[position.get(key) ?? -1] ?? '').trim())]),
    ) as Record<K, string>),
    line,
  }));
}

/** enum 값: 코드와 두 언어의 표시 이름을 모두 받는다. */
export function readLabel<T extends string>(
  section: 'assetType' | 'assetStatus',
  codes: readonly T[],
  value: string,
): T | undefined {
  const label = (locale: Locale, code: T) =>
    (LABELS[locale][section] as Record<string, string>)[code] ?? '';
  return codes.find((c) => [c, label('ko', c), label('en', c)].some((name) => same(name, value)));
}

export const isDay = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(`${value}T00:00:00Z`).toJSON()?.slice(0, 10) === value;

/**
 * 문제를 모으고, 없는 부서·위치는 함께 만든다. 가져오기는 한 번에 하나씩 한다.
 * 이미 있는 값은 이 함수를 부른 뒤에 조회해야 앞선 가져오기의 결과까지 보인다.
 */
export async function startImport(tx: Tx) {
  await lockPlaces(tx);
  const problems: Problem[] = [];
  const problem = (
    line: number,
    column: string,
    code: (typeof IMPORT_PROBLEMS)[number],
    value = '',
  ) => void problems.push({ line, column, code, value });

  const departmentIds = new Map(
    (await tx.select().from(departments)).map((d) => [d.name, d.id] as const),
  );
  const placeName = (p: { building: string; floor: string | null; room: string | null }) =>
    [p.building, p.floor, p.room].filter(Boolean).join(' ');
  const placeKey = (p: { building: string; floor: string | null; room: string | null }) =>
    JSON.stringify([p.building, p.floor, p.room]);
  const locationIds = new Map(
    (await tx.select().from(locations)).map((l) => [placeKey(l), l.id] as const),
  );
  const newDepartments: string[] = [];
  const newLocations: string[] = [];

  return {
    problems,
    problem,
    /** 같은 파일 안에서 겹치는 값 */
    unique() {
      const seen = new Set<string>();
      return (line: number, column: string, value: string) => {
        const key = value.toLowerCase();
        if (seen.has(key)) problem(line, column, 'DUPLICATE', value);
        seen.add(key);
      };
    },
    async departmentId(name: string): Promise<number | null> {
      if (!name) return null;
      const known = departmentIds.get(name);
      if (known) return known;
      const [created] = await tx.insert(departments).values({ code: name, name }).returning();
      if (!created) throw new Error('부서를 만들지 못했습니다.');
      departmentIds.set(name, created.id);
      newDepartments.push(name);
      return created.id;
    },
    async locationId(
      line: number,
      row: { building: string; floor: string; room: string },
    ): Promise<number | null> {
      if (!row.building) {
        if (row.floor || row.room) problem(line, 'building', 'REQUIRED');
        return null;
      }
      const p = { building: row.building, floor: row.floor || null, room: row.room || null };
      const known = locationIds.get(placeKey(p));
      if (known) return known;
      const [created] = await tx.insert(locations).values(p).returning();
      if (!created) throw new Error('위치를 만들지 못했습니다.');
      locationIds.set(placeKey(p), created.id);
      newLocations.push(placeName(p));
      return created.id;
    },
    result: (total: number, commit: boolean): ImportResult => ({
      total,
      committed: commit && problems.length === 0 && total > 0,
      problems: problems.slice(0, 200),
      newDepartments,
      newLocations,
    }),
  };
}

class Rollback extends Error {}

/** 검사와 저장이 같은 코드를 지난다. 미리보기이거나 문제가 있으면 전부 되돌린다. */
export async function runImport(
  transaction: (fn: (tx: Tx) => Promise<void>) => Promise<void>,
  work: (tx: Tx) => Promise<ImportResult>,
): Promise<ImportResult> {
  let result: ImportResult | undefined;
  try {
    await transaction(async (tx) => {
      result = await work(tx);
      if (!result.committed) throw new Rollback();
    });
  } catch (err) {
    if (!(err instanceof Rollback)) throw err;
  }
  if (!result) throw new Error('가져오기 결과가 없습니다.');
  return result;
}
