import { can, type EmployeeListItem, employeeListQuery } from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Building2, Download, Upload } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Dialog } from '@/components/dialog';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { ImportDialog } from '@/components/import-dialog';
import { Pager } from '@/components/pager';
import { DepartmentField, LocationField, selectedId } from '@/components/place-fields';
import { StaleNotice } from '@/components/stale-notice';
import { apiSend } from '@/lib/api';
import { employeeQuery, employeesQuery, locationsQuery, placeLabel } from '@/lib/ledger';
import { departmentsQuery, toQuery } from '@/lib/tickets';

export const Route = createFileRoute('/_app/employees')({
  validateSearch: employeeListQuery,
  component: Employees,
});

function Employees() {
  const { t } = useTranslation('ledger');
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { user } = Route.useRouteContext();
  const writable = can(user.role, 'employee.write');
  const list = useQuery(employeesQuery(search));
  const { data: departments = [] } = useQuery(departmentsQuery);
  const [editing, setEditing] = useState<EmployeeListItem | 'new' | null>(null);
  const [dialog, setDialog] = useState<'import' | 'places' | null>(null);
  // 다른 사람이 퇴직 처리하면 목록에서 빠지므로 목록이 아니라 그 직원을 따로 조회한다.
  const editingId = editing && editing !== 'new' ? editing.id : 0;
  const { data: latest } = useQuery({ ...employeeQuery(editingId), enabled: editingId > 0 });
  const { page, pageSize, ...filter } = search;
  const set = (change: Partial<typeof filter>) =>
    void navigate({ search: { ...search, ...change, page: 1 }, replace: true });

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('employees.title')}</h1>
          <p className="hn-lead">{t('employees.lead')}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/employees/export?${toQuery(filter)}`} className="hn-btn">
            <Download className="hn-i sm" aria-hidden />
            {t('assets.export')}
          </a>
          {writable && (
            <>
              <button type="button" className="hn-btn" onClick={() => setDialog('import')}>
                <Upload className="hn-i sm" aria-hidden />
                {t('assets.import')}
              </button>
              <button type="button" className="hn-btn" onClick={() => setDialog('places')}>
                <Building2 className="hn-i sm" aria-hidden />
                {t('employees.places')}
              </button>
              <button type="button" className="hn-btn primary" onClick={() => setEditing('new')}>
                {t('employees.new')}
              </button>
            </>
          )}
        </div>
      </div>
      <div className="hn-panel">
        <form
          className="grid grid-cols-2 items-end gap-2 border-b border-line p-3 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            const q = String(new FormData(e.currentTarget).get('q')).trim();
            set({ q: q || undefined });
          }}
        >
          <Field
            key={filter.q ?? ''}
            label={t('search', { ns: 'tickets' })}
            name="q"
            type="search"
            defaultValue={filter.q}
            placeholder={t('employees.searchHint')}
            maxLength={100}
            className="col-span-2"
          />
          <FilterSelect
            label={t('field.department')}
            value={filter.departmentId}
            onChange={(v) => set({ departmentId: v ? Number(v) : undefined })}
            options={departments.map((d) => [d.id, d.name])}
            isName
          />
          <Field label={t('employees.state')}>
            {(control) => (
              <select
                {...control}
                className="hn-input"
                value={filter.inactive ? 'inactive' : 'active'}
                onChange={(e) =>
                  set({ inactive: e.currentTarget.value === 'inactive' || undefined })
                }
              >
                <option value="active">{t('employees.active')}</option>
                <option value="inactive">{t('employees.inactive')}</option>
              </select>
            )}
          </Field>
        </form>
        <FormError error={list.error} />
        <div className="hn-table-wrap" aria-busy={list.isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('field.name')}</th>
                <th scope="col">{t('field.employeeNo')}</th>
                <th scope="col">{t('field.department')}</th>
                <th scope="col">{t('field.location')}</th>
                <th scope="col">{t('field.phone')}</th>
                <th scope="col">{t('employees.col.devices')}</th>
                <th scope="col">{t('employees.col.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.items.map((e) => (
                <tr key={e.id}>
                  <td className="font-semibold" translate="no">
                    {e.name}
                  </td>
                  <td data-label={t('field.employeeNo')} className="font-mono" translate="no">
                    {e.employeeNo}
                  </td>
                  <td data-label={t('field.department')} translate="no">
                    {e.departmentName}
                  </td>
                  <td data-label={t('field.location')} translate="no">
                    {e.location}
                  </td>
                  <td data-label={t('field.phone')} translate="no">
                    {e.phone}
                  </td>
                  <td data-label={t('employees.col.devices')}>
                    {e.assetCount > 0 ? (
                      <Link to="/assets" search={{ employeeId: e.id }} className="text-brand-text">
                        {t('employees.devices', { count: e.assetCount })}
                      </Link>
                    ) : (
                      <span className="text-fg-2">{t('employees.noDevices')}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    <Link
                      to="/tickets"
                      search={{ requester: e.id }}
                      className="hn-btn ghost sm"
                      aria-label={`${e.name} ${t('employees.requests')}`}
                    >
                      {t('employees.requests')}
                    </Link>
                    {writable && (
                      <button
                        type="button"
                        className="hn-btn ghost sm"
                        aria-label={`${e.name} ${t('employees.edit')}`}
                        onClick={() => setEditing(e)}
                      >
                        {t('employees.edit')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {list.data?.items.length === 0 && <EmptyState>{t('employees.empty')}</EmptyState>}
        {list.data && (
          <Pager
            page={page}
            pageSize={pageSize}
            total={list.data.total}
            onPage={(next) => void navigate({ search: { ...search, page: next } })}
          />
        )}
      </div>
      <Dialog
        open={editing !== null}
        title={editing === 'new' ? t('employees.new') : t('employees.edit')}
        onClose={() => setEditing(null)}
      >
        {editing && editing !== 'new' && latest && latest.version > editing.version && (
          <div className="mb-4">
            <StaleNotice onRefresh={() => setEditing(latest)} />
          </div>
        )}
        <EmployeeForm
          key={editing === 'new' ? 'new' : editing?.version}
          employee={editing === 'new' ? null : editing}
          onDone={() => setEditing(null)}
        />
      </Dialog>
      <Dialog
        open={dialog === 'places'}
        title={t('employees.places')}
        onClose={() => setDialog(null)}
      >
        <Places />
      </Dialog>
      <ImportDialog kind="employees" open={dialog === 'import'} onClose={() => setDialog(null)} />
    </>
  );
}

function EmployeeForm({
  employee,
  onDone,
}: {
  employee: EmployeeListItem | null;
  onDone: () => void;
}) {
  const { t } = useTranslation('ledger');
  const [isActive, setActive] = useState(employee?.isActive ?? true);
  const save = useMutation({
    mutationFn: (body: object) =>
      employee
        ? apiSend('PATCH', `/api/employees/${employee.id}`, {
            ...body,
            isActive,
            version: employee.version,
          })
        : apiSend('POST', '/api/employees', body),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        save.mutate({
          employeeNo: form.get('employeeNo'),
          name: form.get('name'),
          phone: form.get('phone'),
          departmentId: selectedId(form, 'departmentId'),
          locationId: selectedId(form, 'locationId'),
        });
      }}
    >
      <div className="hn-grid c2">
        <Field
          label={t('field.employeeNo')}
          name="employeeNo"
          defaultValue={employee?.employeeNo}
          maxLength={30}
          autoComplete="off"
          required
        />
        <Field
          label={t('field.name')}
          name="name"
          defaultValue={employee?.name}
          maxLength={50}
          autoComplete="off"
          required
        />
        <DepartmentField defaultValue={employee?.departmentId} />
        <LocationField defaultValue={employee?.locationId} />
      </div>
      <Field
        label={t('field.phone')}
        hint={t('employees.phoneHint')}
        name="phone"
        defaultValue={employee?.phone ?? ''}
        maxLength={50}
        autoComplete="off"
      />
      {employee && (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="size-4 accent-brand"
            checked={isActive}
            onChange={(e) => setActive(e.currentTarget.checked)}
          />
          {t('employees.isActive')}
        </label>
      )}
      {employee && !isActive && employee.assetCount > 0 && (
        <p role="status" className="hn-guard warn text-sm">
          {t('employees.leaverWarning', { count: employee.assetCount })}
        </p>
      )}
      <FormError error={save.error} />
      <button type="submit" className="hn-btn primary" disabled={save.isPending}>
        {save.isPending ? t('form.saving') : t('form.save')}
      </button>
    </form>
  );
}

function Places() {
  const { t } = useTranslation('ledger');
  const { data: departments = [] } = useQuery(departmentsQuery);
  const { data: locations = [] } = useQuery(locationsQuery);
  /** 이름을 바꾸는 중인 부서와, 그때 본 이름 */
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const save = useMutation({
    mutationFn: ({ path, id, ...body }: { path: string; id?: number } & Record<string, unknown>) =>
      id ? apiSend('PATCH', `/api/${path}/${id}`, body) : apiSend('POST', `/api/${path}`, body),
    onSuccess: () => setRenaming(null),
  });
  const submit =
    (path: string, target?: { id: number; name: string }) =>
    async (e: React.SyntheticEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      await save
        .mutateAsync({
          path,
          ...(target && { id: target.id, from: target.name }),
          ...Object.fromEntries(new FormData(form)),
        })
        .then(() => form.reset())
        .catch(() => undefined); // 오류는 아래 FormError가 보여 준다.
    };
  return (
    <div className="grid gap-5">
      <FormError error={save.error} />
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t('employees.departments')}</h3>
        <ul className="m-0 mb-3 grid max-h-56 list-none gap-1 overflow-auto p-0 text-sm">
          {departments.map((d) =>
            renaming?.id === d.id ? (
              <li key={d.id} className="grid gap-2">
                {renaming.name !== d.name && !save.isPending && (
                  <StaleNotice
                    onRefresh={() => {
                      save.reset();
                      setRenaming(d);
                    }}
                  />
                )}
                <form
                  key={renaming.name}
                  className="flex gap-2"
                  onSubmit={submit('departments', renaming)}
                >
                  <input
                    name="name"
                    className="hn-input"
                    aria-label={t('employees.rename')}
                    defaultValue={renaming.name}
                    maxLength={50}
                    required
                  />
                  <button type="submit" className="hn-btn" disabled={save.isPending}>
                    {t('form.save')}
                  </button>
                </form>
              </li>
            ) : (
              <li key={d.id} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate" translate="no">
                  {d.name}
                </span>
                <button
                  type="button"
                  className="hn-btn ghost sm"
                  aria-label={`${d.name} ${t('employees.rename')}`}
                  onClick={() => setRenaming(d)}
                >
                  {t('employees.rename')}
                </button>
              </li>
            ),
          )}
        </ul>
        <form className="flex items-end gap-2" onSubmit={submit('departments')}>
          <Field label={t('employees.addDepartment')} name="name" maxLength={50} required />
          <button type="submit" className="hn-btn" disabled={save.isPending}>
            {t('employees.addDepartment')}
          </button>
        </form>
      </section>
      <section>
        <h3 className="mb-2 text-sm font-semibold">{t('employees.locations')}</h3>
        <ul
          className="m-0 mb-3 grid max-h-40 list-none gap-1 overflow-auto p-0 text-sm"
          translate="no"
        >
          {locations.map((l) => (
            <li key={l.id}>{placeLabel(l)}</li>
          ))}
        </ul>
        <form className="grid gap-2" onSubmit={submit('locations')}>
          <div className="grid grid-cols-3 gap-2">
            <Field label={t('employees.building')} name="building" maxLength={50} required />
            <Field label={t('employees.floor')} name="floor" maxLength={20} />
            <Field label={t('employees.room')} name="room" maxLength={50} />
          </div>
          <button type="submit" className="hn-btn justify-self-start" disabled={save.isPending}>
            {t('employees.addLocation')}
          </button>
        </form>
      </section>
    </div>
  );
}
