import type { FastifyPluginAsyncZod } from '@fastify/type-provider-zod';
import { settings, updateHelpPhoneRequest, updateSettingsRequest } from '@itoc/shared';
import { z } from 'zod';
import { appSettings } from '../../db/schema.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { requireSession } from '../../plugins/auth.ts';

export const settingsRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const config = { access: 'user.manage' } as const;
  const columns = {
    autoCloseHours: appSettings.autoCloseHours,
    helpPhone: appSettings.helpPhone,
  };

  app.get('/settings', { config, schema: { response: { 200: settings } } }, async () => {
    const [row] = await db.select(columns).from(appSettings);
    if (!row) throw new AppError('NOT_FOUND');
    return row;
  });

  /** 이미 확인을 기다리는 요청의 종결 시각은 바뀌지 않는다. 그 시각은 해결할 때 정해져 있다. */
  app.patch(
    '/settings',
    { config, schema: { body: updateSettingsRequest, response: { 204: z.null() } } },
    async (req, reply) => {
      const { autoCloseHours, from } = req.body;
      await db.transaction(async (tx) => {
        const [row] = await tx.select(columns).from(appSettings).for('update');
        if (!row) throw new AppError('NOT_FOUND');
        if (row.autoCloseHours !== from) throw new AppError('VERSION_CONFLICT');
        if (autoCloseHours === from) return;
        await tx.update(appSettings).set({
          autoCloseHours,
          autoCloseDays: Math.ceil(autoCloseHours / 24),
          updatedBy: requireSession(req).user.id,
        });
        await writeAudit(tx, req, {
          action: 'SETTINGS_UPDATE',
          entityType: 'settings',
          before: { autoCloseHours: row.autoCloseHours },
          after: { autoCloseHours },
        });
      });
      return reply.code(204).send(null);
    },
  );

  /** 사고가 났을 때 직원이 걸 전화. 직원 화면에 그대로 나온다. */
  app.patch(
    '/settings/help-phone',
    { config, schema: { body: updateHelpPhoneRequest, response: { 204: z.null() } } },
    async (req, reply) => {
      const { helpPhone, from } = req.body;
      await db.transaction(async (tx) => {
        const [row] = await tx.select(columns).from(appSettings).for('update');
        if (!row) throw new AppError('NOT_FOUND');
        if (row.helpPhone !== from) throw new AppError('VERSION_CONFLICT');
        if (helpPhone === from) return;
        await tx.update(appSettings).set({ helpPhone, updatedBy: requireSession(req).user.id });
        await writeAudit(tx, req, {
          action: 'SETTINGS_UPDATE',
          entityType: 'settings',
          before: { helpPhone: row.helpPhone },
          after: { helpPhone },
        });
      });
      return reply.code(204).send(null);
    },
  );
};
