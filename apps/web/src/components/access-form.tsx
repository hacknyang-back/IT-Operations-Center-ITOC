import { REMEMBER_DAYS, TEMPORARY_HOURS } from '@itoc/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { apiSend } from '@/lib/api';
import { Field, FormError } from './form';

/** 다른 PC에서 요청번호 + 확인코드로 여는 양식 */
export function AccessForm({
  ticketNo,
  onOpened,
}: {
  ticketNo?: string;
  onOpened: (ticketNo: string) => void;
}) {
  const { t } = useTranslation('portal');
  const open = useMutation({
    mutationFn: async (body: { ticketNo: string; accessCode: string; remember: boolean }) => {
      await apiSend('POST', '/api/intake/access', body);
      return body.ticketNo.trim().toUpperCase();
    },
    onSuccess: onOpened,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        open.mutate({
          ticketNo: String(form.get('ticketNo')),
          accessCode: String(form.get('accessCode')),
          remember: form.has('remember'),
        });
      }}
    >
      <Field
        label={t('done.ticketNo')}
        name="ticketNo"
        defaultValue={ticketNo}
        placeholder="REQ-2026-00001"
        pattern="\s*[Rr][Ee][Qq]-\d{4}-\d{5,}\s*"
        autoComplete="off"
        required
      />
      <Field
        label={t('done.code')}
        name="accessCode"
        placeholder="XXXX-XXXX-XXXX"
        className="[&_input]:font-mono"
        autoComplete="off"
        spellCheck={false}
        maxLength={40}
        required
      />
      <RememberField />
      <FormError error={open.error} />
      <button type="submit" className="hn-btn primary" disabled={open.isPending}>
        {t('lookup.open')}
      </button>
      <p className="text-sm text-fg-2">{t('lookup.lost')}</p>
    </form>
  );
}

export function RememberField({ defaultChecked = false }: { defaultChecked?: boolean }) {
  const { t } = useTranslation('portal');
  return (
    <div className="grid gap-1">
      <label className="flex items-center gap-2 text-sm font-semibold">
        <input
          type="checkbox"
          name="remember"
          defaultChecked={defaultChecked}
          className="size-4 accent-brand"
          aria-describedby="remember-hint"
        />
        {t('remember')}
      </label>
      <p id="remember-hint" className="text-xs text-fg-2">
        {t('rememberHint', { days: REMEMBER_DAYS, hours: TEMPORARY_HOURS })}
      </p>
    </div>
  );
}
