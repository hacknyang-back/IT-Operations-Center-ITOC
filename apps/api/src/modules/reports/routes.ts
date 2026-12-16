import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import {
  dashboard,
  ipDuplicate,
  ipDuplicatesQuery,
  listOf,
  paging,
  report,
  reportExport,
  reportExportQuery,
  type ReportFilter,
  reportQuery,
} from '@itoc/shared';
import { count, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { appSettings, auditLogs, reportExports, users } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { requireSession } from '../../plugins/auth.ts';
import { getDashboard } from './dashboard.ts';
import { toReportCsv, toReportPdf, toReportXlsx } from './files.ts';
import { duplicateConditions } from './metrics.ts';
import { buildReport } from './report.ts';

const MIME = {
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv; charset=utf-8',
  pdf: 'application/pdf',
} as const;

export const reportRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get(
    '/dashboard',
    { config: { access: 'dashboard.read' }, schema: { response: { 200: dashboard } } },
    async (req) => getDashboard(db, requireSession(req).user),
  );

  app.get(
    '/ip-duplicates',
    {
      config: { access: 'network.read' },
      schema: { querystring: ipDuplicatesQuery, response: { 200: z.array(ipDuplicate) } },
    },
    async (req) =>
      db
        .select({
          id: auditLogs.id,
          createdAt: auditLogs.createdAt,
          actorName: users.name,
          address: sql<string>`${auditLogs.after}->>'address'`,
          macAddress: sql<string | null>`${auditLogs.after}->>'macAddress'`,
          reason: sql<'IP_TAKEN' | 'MAC_TAKEN'>`${auditLogs.after}->>'reason'`,
        })
        .from(auditLogs)
        .leftJoin(users, eq(users.id, auditLogs.actorId))
        .where(duplicateConditions(req.query))
        .orderBy(desc(auditLogs.id)),
  );

  app.get(
    '/reports',
    {
      config: { access: 'report.create' },
      schema: { querystring: reportQuery, response: { 200: report } },
    },
    async (req) => (await buildReport(db, requireSession(req).user, req.query)).report,
  );

  app.get(
    '/reports/export',
    {
      // PDF는 브라우저를 띄우므로 한 사람이 연달아 만들지 못하게 한다.
      config: { access: 'report.create', rateLimit: { max: 20, timeWindow: 60_000 } },
      schema: { querystring: reportExportQuery },
    },
    async (req, reply) => {
      const { user } = requireSession(req);
      const { format, ...requested } = req.query;
      const built = await buildReport(db, user, requested);
      const [settings] = await db.select({ mode: appSettings.dataMode }).from(appSettings);
      const input = { ...built, locale: user.locale, isSample: settings?.mode === 'SAMPLE' };
      const file = {
        xlsx: () => toReportXlsx(input),
        csv: () => Buffer.from(toReportCsv(input)),
        pdf: () => toReportPdf(input),
      }[format];
      const body = await file();
      const checksum = createHash('sha256').update(body).digest('hex');
      const params: ReportFilter = built.report.filter;
      await db.transaction(async (tx) => {
        const [row] = await tx
          .insert(reportExports)
          .values({
            requestedBy: user.id,
            params,
            format,
            rowCount: built.details.length,
            checksum,
          })
          .returning({ id: reportExports.id });
        await writeAudit(tx, req, {
          action: 'REPORT_EXPORT',
          entityType: 'report',
          entityId: row?.id,
          after: { ...params, format, rowCount: built.details.length, checksum },
        });
      });
      return reply
        .header('content-type', MIME[format])
        .header(
          'content-disposition',
          `attachment; filename="itoc-report-${params.from}_${params.to}.${format}"`,
        )
        .header('cache-control', 'no-store')
        .send(body);
    },
  );

  app.get(
    '/reports/exports',
    {
      config: { access: 'report.create' },
      schema: { querystring: paging, response: { 200: listOf(reportExport) } },
    },
    async (req) => {
      const { user } = requireSession(req);
      const where = user.role === 'AGENT' ? eq(reportExports.requestedBy, user.id) : undefined;
      const [total] = await db.select({ n: count() }).from(reportExports).where(where);
      const items = await db
        .select({
          id: reportExports.id,
          createdAt: reportExports.createdAt,
          requestedByName: users.name,
          format: reportExports.format,
          params: sql<ReportFilter>`${reportExports.params}`,
          rowCount: reportExports.rowCount,
          checksum: reportExports.checksum,
        })
        .from(reportExports)
        .innerJoin(users, eq(users.id, reportExports.requestedBy))
        .where(where)
        .orderBy(desc(reportExports.id))
        .limit(req.query.pageSize)
        .offset((req.query.page - 1) * req.query.pageSize);
      return { items, total: total?.n ?? 0 };
    },
  );
};
