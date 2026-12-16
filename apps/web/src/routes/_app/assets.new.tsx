import type { AssetFields } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AssetForm } from '@/components/asset-form';
import { requirePermission } from '@/lib/session';
import { apiSend } from '@/lib/api';

export const Route = createFileRoute('/_app/assets/new')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'asset.write'),
  component: NewAsset,
});

function NewAsset() {
  const { t } = useTranslation('ledger');
  const navigate = Route.useNavigate();
  const save = useMutation({
    mutationFn: (fields: AssetFields) =>
      apiSend('POST', '/api/assets', fields, z.object({ id: z.int() })),
    onSuccess: ({ id }) => navigate({ to: '/assets/$id', params: { id } }),
  });
  return (
    <div className="mx-auto max-w-[860px]">
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('assets.new')}</h1>
          <p className="hn-lead">{t('assets.newLead')}</p>
        </div>
      </div>
      <div className="hn-panel p-4">
        <AssetForm
          error={save.error}
          pending={save.isPending}
          onSubmit={(fields) => save.mutate(fields)}
          onCancel={() => void navigate({ to: '/assets' })}
        />
      </div>
    </div>
  );
}
