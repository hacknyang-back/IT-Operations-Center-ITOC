import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  createEmployeeRequest,
  departmentRequest,
  employeeFilter,
  employeeListItem,
  employeeListQuery,
  idParams,
  importRequest,
  importResult,
  listOf,
  locationRequest,
  person,
  place,
  renameDepartmentRequest,
  updateEmployeeRequest,
} from '@itoc/shared';
import { z } from 'zod';
import { readSnapshot } from '../../db/client.ts';
import { departments, locations } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { csvReply, IMPORT_BODY_LIMIT } from '../../lib/csv-reply.ts';
import { requireSession } from '../../plugins/auth.ts';
import * as service from './service.ts';

const created = z.object({ id: z.int() });
const noContent = { 204: z.null() };

/** 직원 대장과 부서·위치. 로그인 계정(users)은 다루지 않는다. */
export const directoryRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const read = { access: 'employee.read' } as const;
  const write = { access: 'employee.write' } as const;

  app.get(
    '/people',
    {
      config: read,
      schema: {
        querystring: z.object({ q: z.string().trim().min(1).max(50) }),
        response: { 200: z.array(person) },
      },
    },
    async (req) => service.searchPeople(db, req.query.q),
  );

  app.get(
    '/employees',
    {
      config: read,
      schema: { querystring: employeeListQuery, response: { 200: listOf(employeeListItem) } },
    },
    async (req) => readSnapshot(db, (tx) => service.listEmployees(tx, req.query)),
  );
  app.get(
    '/employees/export',
    { config: read, schema: { querystring: employeeFilter } },
    async (req, reply) => {
      const { user } = requireSession(req);
      const csv = await service.exportEmployees(db, req.query, user.locale);
      return csvReply(reply, 'employees', csv, () =>
        writeAudit(db, req, { action: 'EMPLOYEE_EXPORT', after: req.query }),
      );
    },
  );
  app.post(
    '/employees/import',
    {
      config: write,
      bodyLimit: IMPORT_BODY_LIMIT,
      schema: { body: importRequest, response: { 200: importResult } },
    },
    async (req) => service.importEmployees(db, req, req.body),
  );
  app.get(
    '/employees/:id',
    { config: read, schema: { params: idParams, response: { 200: employeeListItem } } },
    async (req) => service.getEmployee(db, req.params.id),
  );
  app.post(
    '/employees',
    { config: write, schema: { body: createEmployeeRequest, response: { 201: created } } },
    async (req, reply) => reply.code(201).send(await service.createEmployee(db, req, req.body)),
  );
  app.patch(
    '/employees/:id',
    {
      config: write,
      schema: { params: idParams, body: updateEmployeeRequest, response: noContent },
    },
    async (req, reply) => {
      await service.updateEmployee(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );

  // ── 부서·위치 ──
  app.get(
    '/departments',
    {
      config: read,
      schema: { response: { 200: z.array(z.object({ id: z.int(), name: z.string() })) } },
    },
    async () => db.select().from(departments).orderBy(departments.name),
  );
  app.post(
    '/departments',
    { config: write, schema: { body: departmentRequest, response: { 201: created } } },
    async (req, reply) =>
      reply.code(201).send(await service.createDepartment(db, req, req.body.name)),
  );
  app.patch(
    '/departments/:id',
    {
      config: write,
      schema: { params: idParams, body: renameDepartmentRequest, response: noContent },
    },
    async (req, reply) => {
      await service.renameDepartment(db, req, req.params.id, req.body);
      return reply.code(204).send(null);
    },
  );
  app.get('/locations', { config: read, schema: { response: { 200: z.array(place) } } }, async () =>
    db.select().from(locations).orderBy(locations.building, locations.floor, locations.room),
  );
  app.post(
    '/locations',
    { config: write, schema: { body: locationRequest, response: { 201: created } } },
    async (req, reply) => reply.code(201).send(await service.createLocation(db, req, req.body)),
  );
};
