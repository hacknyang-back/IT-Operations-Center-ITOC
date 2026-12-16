import { z } from 'zod';
import { day, flag, id, line, optionalLine, paging, timestamp, version } from './common.ts';
import { ASSET_STATUSES, ASSET_TYPES, type AssetType } from './enums.ts';
import { assetIp, basicAsset } from './tickets.ts';

/** 관리 담당자·펌웨어 같은 추가 정보를 갖는 장비 */
export const NETWORK_TYPES: readonly AssetType[] = ['SWITCH', 'ROUTER', 'AP', 'FIREWALL', 'NAC'];

/** "보증 만료 임박"으로 보는 기간 */
export const WARRANTY_SOON_DAYS = 90;

export const assetFilter = z.object({
  q: z.coerce.string().trim().max(100).optional(),
  type: z.enum(ASSET_TYPES).optional(),
  status: z.enum(ASSET_STATUSES).optional(),
  departmentId: id.optional(),
  locationId: id.optional(),
  employeeId: id.optional(),
  /** WARRANTY_SOON_DAYS 안에 보증이 끝나는, 폐기하지 않은 장비 */
  warrantySoon: flag.optional(),
});
export type AssetFilter = z.infer<typeof assetFilter>;

export const assetListQuery = assetFilter.extend({
  ...paging.shape,
  sort: z.enum(['tag', 'newest', 'warranty']).default('tag'),
});
export type AssetListQuery = z.infer<typeof assetListQuery>;

export const assetListItem = basicAsset.extend({
  serialNo: z.string().nullable(),
  hostname: z.string().nullable(),
  status: z.enum(ASSET_STATUSES),
  employeeId: z.int().nullable(),
  employeeNo: z.string().nullable(),
  employeeName: z.string().nullable(),
  departmentName: z.string().nullable(),
  location: z.string().nullable(),
  acquiredOn: z.string().nullable(),
  warrantyUntil: z.string().nullable(),
});
export type AssetListItem = z.infer<typeof assetListItem>;

const optionalDay = z
  .union([z.literal('').transform(() => null), day])
  .nullish()
  .transform((v) => v ?? null);

const networkFields = z.object({
  role: line(100),
  firmware: optionalLine(100),
  rackPosition: optionalLine(100),
  managerId: id.nullish(),
});

export const assetFields = z.object({
  assetTag: line(50),
  type: z.enum(ASSET_TYPES),
  manufacturer: line(100),
  model: line(100),
  serialNo: optionalLine(100),
  hostname: optionalLine(100),
  departmentId: id.nullish(),
  locationId: id.nullish(),
  acquiredOn: optionalDay,
  warrantyUntil: optionalDay,
  notes: optionalLine(2000),
  /** CPU·RAM·OS처럼 유형마다 다른 정보 */
  specs: z.record(line(50), line(200)).default({}),
  /** NETWORK_TYPES일 때만 저장한다. */
  network: networkFields.nullish(),
});
export type AssetFields = z.input<typeof assetFields>;
export const createAssetRequest = assetFields;
export const updateAssetRequest = assetFields.extend({ version });

/** 사람 없이 장소에만 설치하는 경우(공용 프린터 등)는 employeeId를 비운다. */
export const assignAssetRequest = z
  .object({
    version,
    employeeId: id.nullish(),
    /** 비우면 직원 대장의 부서·위치를 쓴다. */
    departmentId: id.nullish(),
    locationId: id.nullish(),
    note: optionalLine(500),
  })
  .refine((v) => v.employeeId || v.departmentId || v.locationId);

export const returnAssetRequest = z.object({
  version,
  status: z.enum(['SPARE', 'REPAIR', 'RETIRED', 'LOST']).default('SPARE'),
  /** 회수한 장비를 둘 곳 */
  locationId: id.nullish(),
  note: optionalLine(500),
});

export const assetStatusRequest = z.object({
  version,
  status: z.enum(ASSET_STATUSES),
  reason: optionalLine(500),
});

/** 변경 전후. 바뀐 항목만 있고, 부서·위치·사람은 바꿀 당시의 이름이다. */
export const change = z.object({
  id: z.int(),
  action: z.string(),
  actorName: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
  createdAt: timestamp,
});
export type Change = z.infer<typeof change>;

export const assetDetail = assetListItem.extend({
  version: z.int(),
  departmentId: z.int().nullable(),
  locationId: z.int().nullable(),
  retiredOn: z.string().nullable(),
  notes: z.string().nullable(),
  specs: z.record(z.string(), z.string()),
  network: z
    .object({
      role: z.string(),
      firmware: z.string().nullable(),
      rackPosition: z.string().nullable(),
      managerId: z.int().nullable(),
      managerName: z.string().nullable(),
    })
    .nullable(),
  ips: z.array(assetIp),
  assignments: z.array(
    z.object({
      id: z.int(),
      employeeNo: z.string().nullable(),
      employeeName: z.string().nullable(),
      departmentName: z.string().nullable(),
      location: z.string().nullable(),
      assignedAt: timestamp,
      returnedAt: timestamp.nullable(),
      assignedByName: z.string(),
      returnedByName: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  changes: z.array(change),
});
export type AssetDetail = z.infer<typeof assetDetail>;

// ── CSV 가져오기(자산·직원 공통) ──

export const IMPORT_MAX_ROWS = 5000;
export const importRequest = z.object({
  csv: z.string().min(1),
  /** false면 검사만 한다. true여도 문제가 하나라도 있으면 아무것도 저장하지 않는다. */
  commit: z.boolean(),
});
export const IMPORT_PROBLEMS = ['REQUIRED', 'INVALID', 'DUPLICATE', 'TAKEN', 'NOT_FOUND'] as const;
export const importResult = z.object({
  total: z.int(),
  committed: z.boolean(),
  problems: z.array(
    z.object({
      /** 파일에서 몇 번째 줄인지(첫 줄은 열 이름) */
      line: z.int(),
      column: z.string(),
      code: z.enum(IMPORT_PROBLEMS),
      value: z.string(),
    }),
  ),
  /** 대장에 없어 함께 만들 부서와 위치. 오타인지 확인할 수 있게 먼저 보여 준다. */
  newDepartments: z.array(z.string()),
  newLocations: z.array(z.string()),
});
export type ImportResult = z.infer<typeof importResult>;
