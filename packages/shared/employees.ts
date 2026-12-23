import { z } from 'zod';
import { flag, id, line, optionalLine, paging, person, version } from './common.ts';

export const employeeFilter = z.object({
  q: z.coerce.string().trim().max(100).optional(),
  departmentId: id.optional(),
  /** 생략하면 재직자만 */
  inactive: flag.optional(),
});
export const employeeListQuery = employeeFilter.extend(paging.shape);
export type EmployeeListQuery = z.infer<typeof employeeListQuery>;

export const employeeListItem = person.extend({
  phone: z.string().nullable(),
  departmentId: z.int().nullable(),
  locationId: z.int().nullable(),
  location: z.string().nullable(),
  isActive: z.boolean(),
  assetCount: z.int(),
  version: z.int(),
});
export type EmployeeListItem = z.infer<typeof employeeListItem>;

const fields = z.object({
  employeeNo: line(30),
  name: line(50),
  phone: optionalLine(50),
  departmentId: id.nullish(),
  locationId: id.nullish(),
});
export const createEmployeeRequest = fields;
export const updateEmployeeRequest = fields.extend({ isActive: z.boolean(), version });

export const departmentRequest = z.object({ name: line(50) });
/** from은 화면에서 본 지금 이름. 그 사이 다른 사람이 바꿨으면 409로 거부한다. */
export const renameDepartmentRequest = departmentRequest.extend({ from: z.string() });
export const locationRequest = z.object({
  building: line(50),
  floor: optionalLine(20),
  room: optionalLine(50),
});
export const place = z.object({
  id: z.int(),
  building: z.string(),
  floor: z.string().nullable(),
  room: z.string().nullable(),
});
export type Place = z.infer<typeof place>;
