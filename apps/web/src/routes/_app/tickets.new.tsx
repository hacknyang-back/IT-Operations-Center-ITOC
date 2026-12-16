import {
  createdRequest,
  createdTicket,
  type CreateInternalRequest,
  type CreateTicketRequest,
  myAsset,
  TICKET_PRIORITIES,
} from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { AccessCode } from '@/components/access-code';
import { Field, FormError } from '@/components/form';
import { Panel } from '@/components/panel';
import { type Option, SearchSelect } from '@/components/search-select';
import { apiGet, apiSend } from '@/lib/api';
import { categoryLabel } from '@/lib/labels';
import { agentsQuery, categoriesQuery, departmentsQuery, searchPeople } from '@/lib/tickets';

export const Route = createFileRoute('/_app/tickets/new')({
  validateSearch: z.object({ kind: z.enum(['REQUEST', 'INTERNAL']).default('REQUEST') }),
  component: NewTicket,
});

function NewTicket() {
  const { t } = useTranslation('tickets');
  const { kind } = Route.useSearch();
  return (
    <div className="mx-auto max-w-[760px]">
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('new.title')}</h1>
          <p className="hn-lead">
            {kind === 'REQUEST' ? t('new.requestLead') : t('new.internalLead')}
          </p>
        </div>
      </div>
      <nav className="hn-seg mb-3" aria-label={t('new.mode')}>
        {(['REQUEST', 'INTERNAL'] as const).map((k) => (
          <Link
            key={k}
            to="/tickets/new"
            search={{ kind: k }}
            aria-current={kind === k ? 'true' : undefined}
          >
            {k === 'REQUEST' ? t('new.request') : t('new.internal')}
          </Link>
        ))}
      </nav>
      {kind === 'REQUEST' ? <RequestForm /> : <InternalForm />}
    </div>
  );
}

const text = (form: FormData, name: string) => String(form.get(name) ?? '');

function RequestForm() {
  const { t } = useTranslation('tickets');
  const { data: departments = [] } = useQuery(departmentsQuery);
  const [listed, setListed] = useState(true);
  const [employee, setEmployee] = useState<Option | null>(null);
  const devices = useQuery({
    queryKey: ['employee-devices', employee?.id],
    queryFn: () => apiGet(`/api/people/${employee?.id}/devices`, z.array(myAsset)),
    enabled: employee !== null,
  });
  const save = useMutation({
    mutationFn: (body: CreateTicketRequest) =>
      apiSend('POST', '/api/tickets', body, createdRequest),
  });

  if (save.data) {
    return (
      <Panel title={t('code.title')}>
        <AccessCode ticketNo={save.data.ticketNo} code={save.data.accessCode} />
        <Link to="/tickets/$id" params={{ id: save.data.id }} className="hn-btn primary mt-4">
          {t('code.open')}
        </Link>
      </Panel>
    );
  }
  return (
    <form
      className="hn-panel grid gap-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        save.mutate({
          channel: text(form, 'channel') === 'IN_PERSON' ? 'IN_PERSON' : 'PHONE',
          ...(listed
            ? { employeeId: employee?.id }
            : {
                requesterName: text(form, 'requesterName'),
                departmentId: Number(text(form, 'departmentId')) || undefined,
              }),
          title: text(form, 'title'),
          description: text(form, 'description'),
          categoryId: Number(text(form, 'categoryId')),
          contactPhone: text(form, 'contactPhone'),
          locationText: text(form, 'locationText'),
          isSensitive: form.has('isSensitive'),
          assetIds: form.getAll('assetIds').map(Number),
        });
      }}
    >
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-2 p-0 text-sm font-semibold">{t('new.channel')}</legend>
        <div className="flex gap-2">
          {(['PHONE', 'IN_PERSON'] as const).map((c) => (
            <label key={c} className="itoc-choice">
              <input type="radio" name="channel" value={c} defaultChecked={c === 'PHONE'} />
              {t(`channel.${c}`, { ns: 'enums' })}
            </label>
          ))}
        </div>
      </fieldset>
      {listed ? (
        <SearchSelect
          label={t('new.employee')}
          hint={t('new.employeeHint')}
          value={employee}
          onChange={setEmployee}
          queryKey={['people']}
          search={searchPeople}
        />
      ) : (
        <div className="hn-grid c2">
          <Field label={t('new.name')} name="requesterName" maxLength={50} required />
          <Field label={t('filter.department')}>
            {(control) => (
              <select {...control} name="departmentId" className="hn-input">
                <option value="">{t('events.none')}</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id} translate="no">
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      )}
      <button
        type="button"
        className="cursor-pointer justify-self-start text-sm text-brand-text underline"
        onClick={() => setListed(!listed)}
      >
        {listed ? t('new.notListed') : t('new.listed')}
      </button>
      {listed && devices.data && devices.data.length > 0 && (
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 p-0 text-sm font-semibold">{t('new.devices')}</legend>
          <div className="flex flex-wrap gap-2">
            {devices.data.map((d) => (
              <label key={d.id} className="itoc-choice">
                <input type="checkbox" name="assetIds" value={d.id} />
                {t(`assetType.${d.type}`, { ns: 'enums' })}
                <span translate="no">
                  {d.model} ({d.assetTag})
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <CommonFields kind="REQUEST" />
      <div className="hn-grid c2">
        <Field label={t('new.phone')} name="contactPhone" maxLength={50} autoComplete="off" />
        <Field label={t('new.location')} name="locationText" maxLength={200} autoComplete="off" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="isSensitive" className="size-4 accent-brand" />
        {t('new.sensitive')}
      </label>
      <FormError error={save.error} />
      <button
        type="submit"
        className="hn-btn primary justify-self-start"
        disabled={save.isPending || (listed && !employee)}
      >
        {save.isPending ? t('new.saving') : t('new.save')}
      </button>
    </form>
  );
}

function InternalForm() {
  const { t } = useTranslation('tickets');
  const navigate = Route.useNavigate();
  const { data: agents = [] } = useQuery(agentsQuery);
  const save = useMutation({
    mutationFn: (body: CreateInternalRequest) =>
      apiSend('POST', '/api/tickets/internal', body, createdTicket),
    onSuccess: ({ id }) => navigate({ to: '/tickets/$id', params: { id } }),
  });
  return (
    <form
      className="hn-panel grid gap-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        save.mutate({
          title: text(form, 'title'),
          description: text(form, 'description'),
          categoryId: Number(text(form, 'categoryId')),
          priority: TICKET_PRIORITIES.find((p) => p === text(form, 'priority')) ?? 'P3',
          scheduledFor: text(form, 'scheduledFor') || null,
          assigneeId: Number(text(form, 'assigneeId')) || null,
        });
      }}
    >
      <CommonFields kind="INTERNAL" />
      <div className="hn-grid c2">
        <Field label={t('new.priority')}>
          {(control) => (
            <select {...control} name="priority" className="hn-input" defaultValue="P3">
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`, { ns: 'enums' })}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('new.assignee')}>
          {(control) => (
            <select {...control} name="assigneeId" className="hn-input">
              <option value="">{t('new.later')}</option>
              {agents.map((a) => (
                <option key={a.id} value={a.id} translate="no">
                  {a.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field
          label={t('new.scheduledFor')}
          name="scheduledFor"
          type="date"
          hint={t('new.scheduledHint')}
        />
      </div>
      <FormError error={save.error} />
      <button type="submit" className="hn-btn primary justify-self-start" disabled={save.isPending}>
        {save.isPending ? t('new.saving') : t('new.save')}
      </button>
    </form>
  );
}

function CommonFields({ kind }: { kind: 'REQUEST' | 'INTERNAL' }) {
  const { t } = useTranslation('tickets');
  const { data: categories = [] } = useQuery(categoriesQuery);
  return (
    <>
      <Field label={t('new.titleField')} name="title" maxLength={200} autoComplete="off" required />
      <Field label={t('new.category')} required>
        {(control) => (
          <select {...control} name="categoryId" className="hn-input" required defaultValue="">
            <option value="" disabled>
              {t('select', { ns: 'common' })}
            </option>
            {categories
              .filter((c) => c.kind === kind)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {categoryLabel(c.code, c.name)}
                </option>
              ))}
          </select>
        )}
      </Field>
      <Field label={t('new.description')} required={kind === 'INTERNAL'}>
        {(control) => (
          <textarea
            {...control}
            name="description"
            className="hn-input"
            rows={4}
            maxLength={10_000}
            required={kind === 'INTERNAL'}
          />
        )}
      </Field>
    </>
  );
}
