import { z } from 'zod';
import { id, line, version } from './common.ts';
import { ASSET_TYPES, SEAT_COLUMNS, SEAT_ROWS } from './enums.ts';

export const placeableAsset = z.object({
  id: z.int(),
  assetTag: z.string(),
  type: z.enum(ASSET_TYPES),
  model: z.string(),
});
export type PlaceableAsset = z.infer<typeof placeableAsset>;

/** 자리에 있는 장비와 그 장비에 할당된 IP. 장비·IP 대장에서 그때그때 읽는다. */
const seatDevice = z.object({
  id: z.int(),
  assetTag: z.string(),
  type: z.enum(ASSET_TYPES),
  model: z.string(),
  hostname: z.string().nullable(),
  ips: z.array(z.string()),
});

export const seat = z.object({
  id: z.int(),
  locationId: z.int(),
  label: z.string(),
  x: z.int(),
  y: z.int(),
  version: z.int(),
  employee: z
    .object({
      id: z.int(),
      name: z.string(),
      employeeNo: z.string(),
      departmentName: z.string().nullable(),
    })
    .nullable(),
  /** 프린터처럼 자리에 놓인 장비. 있으면 devices에도 들어 있다. */
  assetId: z.int().nullable(),
  devices: z.array(seatDevice),
});
export type Seat = z.infer<typeof seat>;

export const seatMap = z.object({
  areas: z.array(
    z.object({
      id: z.int(),
      building: z.string(),
      floor: z.string().nullable(),
      room: z.string().nullable(),
      /** 대장의 위치가 이곳인데 아직 자리가 없는 재직자 */
      unseated: z.int(),
    }),
  ),
  seats: z.array(seat),
});
export type SeatMap = z.infer<typeof seatMap>;
export type SeatArea = SeatMap['areas'][number];

const cell = {
  x: z
    .int()
    .min(0)
    .max(SEAT_COLUMNS - 1),
  y: z
    .int()
    .min(0)
    .max(SEAT_ROWS - 1),
};
export const createSeatRequest = z.object({ locationId: id, label: line(20), ...cell });
export const updateSeatRequest = z.object({
  label: line(20),
  ...cell,
  employeeId: id.nullable(),
  assetId: id.nullable(),
  version,
});
export type UpdateSeatRequest = z.infer<typeof updateSeatRequest>;
export const fillSeatsRequest = z.object({ locationId: id });

const normalize = (text: string) => text.toLowerCase().replaceAll(/\s/g, '');
/** 이름·사번·부서·자리 번호·장비·IP 가운데 하나라도 맞으면 찾은 것이다. */
export function seatMatches(target: Seat, query: string): boolean {
  const q = normalize(query);
  if (!q) return false;
  const { employee, devices } = target;
  return [
    target.label,
    employee?.name,
    employee?.employeeNo,
    employee?.departmentName,
    ...devices.flatMap((d) => [d.assetTag, d.model, d.hostname, ...d.ips]),
  ].some((v) => v && normalize(v).includes(q));
}
