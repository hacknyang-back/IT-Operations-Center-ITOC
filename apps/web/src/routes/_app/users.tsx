import {
  MAX_AUTO_CLOSE_HOURS,
  TEMPORARY_PASSWORD_HOURS,
  temporaryPasswordResponse,
  USER_ROLES,
  type UserListItem,
} from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { Phone, Timer } from 'lucide-react';
import { useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Dialog } from '@/components/dialog';
import { Field, FormError } from '@/components/form';
import { Facts, NAME, Panel } from '@/components/panel';
import { type Option, SearchSelect } from '@/components/search-select';
import { isStale, StaleNotice, usePinned } from '@/components/stale-notice';
import { Time } from '@/components/ticket-bits';
import { settingsQuery, usersQuery } from '@/lib/admin';
import { apiSend } from '@/lib/api';
import { requirePermission } from '@/lib/session';
import { searchPeople } from '@/lib/tickets';

export const Route = createFileRoute('/_app/users')({
  beforeLoad: ({ context }) => requirePermission(context.user, 'user.manage'),
  component: Users,
});

type Open = { mode: 'new' } | { mode: 'edit' | 'reset'; target: UserListItem };

function Users() {
  const { t } = useTranslation('admin');
  const { user: me } = Route.useRouteContext();
  const list = useQuery(usersQuery);
  const [open, setOpen] = useState<Open | null>(null);
  const close = () => setOpen(null);
  const target = open?.mode === 'edit' || open?.mode === 'reset' ? open.target : null;
  const latest = target && list.data?.find((u) => u.id === target.id);
  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('users.title')}</h1>
          <p className="hn-lead">{t('users.lead')}</p>
        </div>
        <button type="button" className="hn-btn primary" onClick={() => setOpen({ mode: 'new' })}>
          {t('users.new')}
        </button>
      </div>
      <div className="hn-panel">
        <FormError error={list.error} />
        <div className="hn-table-wrap" aria-busy={list.isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('users.name')}</th>
                <th scope="col">{t('users.loginId')}</th>
                <th scope="col">{t('users.role')}</th>
                <th scope="col">{t('users.employee')}</th>
                <th scope="col">{t('users.state')}</th>
                <th scope="col">{t('users.lastLogin')}</th>
                <th scope="col">{t('users.open')}</th>
                <th scope="col">{t('users.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {list.data?.map((u) => (
                <tr key={u.id}>
                  <td className="font-semibold" translate="no">
                    {u.name}
                  </td>
                  <td data-label={t('users.loginId')} className="font-mono" translate="no">
                    {u.loginId}
                  </td>
                  <td data-label={t('users.role')}>{t(`role.${u.role}`, { ns: 'common' })}</td>
                  <td data-label={t('users.employee')} translate="no">
                    {u.employeeNo && `${u.employeeName} (${u.employeeNo})`}
                  </td>
                  <td data-label={t('users.state')}>
                    <State user={u} />
                  </td>
                  <td data-label={t('users.lastLogin')}>
                    {u.lastLoginAt ? (
                      <Time value={u.lastLoginAt} />
                    ) : (
                      <span className="text-fg-2">{t('users.never')}</span>
                    )}
                  </td>
                  <td data-label={t('users.open')}>
                    {u.openCount > 0 ? (
                      <Link
                        to="/tickets"
                        search={{ status: 'OPEN', assignee: u.id }}
                        className="text-brand-text"
                      >
                        {t('users.openCount', { count: u.openCount })}
                      </Link>
                    ) : (
                      <span className="text-fg-2">{t('users.noOpen')}</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap">
                    <button
                      type="button"
                      className="hn-btn ghost sm"
                      aria-label={`${u.name} ${t('users.edit')}`}
                      onClick={() => setOpen({ mode: 'edit', target: u })}
                    >
                      {t('users.edit')}
                    </button>
                    {u.id !== me.id && (
                      <button
                        type="button"
                        className="hn-btn ghost sm"
                        aria-label={`${u.name} ${t('users.reset')}`}
                        onClick={() => setOpen({ mode: 'reset', target: u })}
                      >
                        {t('users.reset')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <AutoClose />
      <HelpPhone />
      <Dialog open={open !== null} title={t(`users.${open?.mode ?? 'new'}`)} onClose={close}>
        {open?.mode === 'new' && <CreateForm />}
        {open?.mode === 'edit' && latest && isStale(open.target, latest) && (
          <div className="mb-4">
            <StaleNotice onRefresh={() => setOpen({ mode: 'edit', target: latest })} />
          </div>
        )}
        {open?.mode === 'edit' && (
          <EditForm
            key={open.target.version}
            user={open.target}
            isMe={open.target.id === me.id}
            onDone={close}
          />
        )}
        {open?.mode === 'reset' && <ResetForm user={latest ?? open.target} />}
      </Dialog>
    </>
  );
}

const isLocked = (u: UserListItem) => u.lockedUntil !== null && u.lockedUntil > new Date();

function State({ user }: { user: UserListItem }) {
  const { t } = useTranslation('admin');
  if (!user.isActive) return <span className="hn-badge">{t('users.inactive')}</span>;
  return (
    <span className="inline-flex flex-wrap gap-1.5">
      <span className="hn-badge ok">{t('users.active')}</span>
      {isLocked(user) && <span className="hn-badge err">{t('users.locked')}</span>}
      {user.mustChangePassword && <span className="hn-badge warn">{t('users.mustChange')}</span>}
    </span>
  );
}

/** 임시 비밀번호는 이 창에만 있다. gcTime 0이라 창을 닫으면 메모리에서도 사라진다. */
const useIssue = (path: string) =>
  useMutation({
    mutationFn: (body: object) => apiSend('POST', path, body, temporaryPasswordResponse),
    gcTime: 0,
  });

function Issued({ loginId, password }: { loginId: string; password: string }) {
  const { t } = useTranslation('admin');
  return (
    <div className="grid gap-3" role="status">
      <Facts
        items={[
          [
            t('users.loginId'),
            <b key="id" className="font-mono text-lg" translate="no">
              {loginId}
            </b>,
          ],
          [
            t('users.temporaryPassword'),
            <b key="pw" className="font-mono text-lg" translate="no" data-testid="temp-password">
              {password}
            </b>,
          ],
        ]}
      />
      <p className="hn-guard warn text-sm">
        {t('users.temporaryHint', { hours: TEMPORARY_PASSWORD_HOURS })}
      </p>
    </div>
  );
}

function RoleField({ value, disabled }: { value?: UserListItem['role']; disabled?: boolean }) {
  const { t } = useTranslation('admin');
  return (
    <Field label={t('users.role')} required>
      {(control) => (
        <select
          {...control}
          name="role"
          className="hn-input"
          defaultValue={value ?? 'AGENT'}
          disabled={disabled}
        >
          {USER_ROLES.map((role) => (
            <option key={role} value={role}>
              {t(`role.${role}`, { ns: 'common' })}
            </option>
          ))}
        </select>
      )}
    </Field>
  );
}

function EmployeeField({
  value,
  onChange,
}: {
  value: Option | null;
  onChange: (option: Option | null) => void;
}) {
  const { t } = useTranslation('admin');
  return (
    <SearchSelect
      label={t('users.employee')}
      hint={t('users.employeeHint')}
      value={value}
      onChange={onChange}
      queryKey={['people']}
      search={searchPeople}
    />
  );
}

function CreateForm() {
  const { t } = useTranslation('admin');
  const [employee, setEmployee] = useState<Option | null>(null);
  const create = useIssue('/api/users');
  if (create.data)
    return <Issued loginId={create.data.loginId} password={create.data.temporaryPassword} />;
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        create.mutate({
          loginId: form.get('loginId'),
          name: form.get('name'),
          role: form.get('role'),
          employeeId: employee?.id ?? null,
        });
      }}
    >
      <Field
        label={t('users.loginId')}
        hint={t('users.loginIdHint')}
        name="loginId"
        pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,63}"
        maxLength={64}
        autoComplete="off"
        required
      />
      <div className="hn-grid c2">
        <Field label={t('users.name')} name="name" maxLength={50} autoComplete="off" required />
        <RoleField />
      </div>
      <EmployeeField value={employee} onChange={setEmployee} />
      <FormError error={create.error} />
      <button type="submit" className="hn-btn primary" disabled={create.isPending}>
        {t('users.new')}
      </button>
    </form>
  );
}

function EditForm({
  user,
  isMe,
  onDone,
}: {
  user: UserListItem;
  isMe: boolean;
  onDone: () => void;
}) {
  const { t } = useTranslation('admin');
  const [isActive, setActive] = useState(user.isActive);
  const [employee, setEmployee] = useState<Option | null>(
    user.employeeId === null
      ? null
      : { id: user.employeeId, label: user.employeeName ?? '', detail: user.employeeNo },
  );
  const save = useMutation({
    mutationFn: (body: object) => apiSend('PATCH', `/api/users/${user.id}`, body),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        save.mutate({
          name: form.get('name'),
          role: form.get('role') ?? user.role, // 비활성 입력은 FormData에 없다.
          employeeId: employee?.id ?? null,
          isActive,
          version: user.version,
        });
      }}
    >
      <p className="text-sm">
        <span className="text-fg-2">{t('users.loginId')}</span>{' '}
        <b className="font-mono" translate="no">
          {user.loginId}
        </b>
      </p>
      <div className="hn-grid c2">
        <Field
          label={t('users.name')}
          name="name"
          defaultValue={user.name}
          maxLength={50}
          autoComplete="off"
          required
        />
        <RoleField value={user.role} disabled={isMe} />
      </div>
      <EmployeeField value={employee} onChange={setEmployee} />
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-brand"
          checked={isActive}
          disabled={isMe}
          onChange={(e) => setActive(e.currentTarget.checked)}
        />
        {t('users.isActive')}
      </label>
      {isMe && <p className="text-xs text-fg-2">{t('users.ownAccount')}</p>}
      {user.isActive && !isActive && (
        <p role="status" className="hn-guard warn text-sm">
          {t('users.deactivateHint')}
          {user.openCount > 0 && ` ${t('users.openWarning', { count: user.openCount })}`}
        </p>
      )}
      <FormError error={save.error} />
      <button type="submit" className="hn-btn primary" disabled={save.isPending}>
        {t('save', { ns: 'common' })}
      </button>
    </form>
  );
}

function ResetForm({ user: latest }: { user: UserListItem }) {
  const { t } = useTranslation('admin');
  const { base: user, stale, refresh } = usePinned(latest);
  const reset = useIssue(`/api/users/${user.id}/reset-password`);
  if (reset.data)
    return <Issued loginId={reset.data.loginId} password={reset.data.temporaryPassword} />;
  return (
    <div className="grid gap-4">
      <p className="text-sm">
        <Trans t={t} i18nKey="users.resetLead" values={{ name: user.name }} components={NAME} />
      </p>
      <FormError error={reset.error} />
      {stale && !reset.isPending && (
        <StaleNotice
          action={t('stale.continue', { ns: 'common' })}
          onRefresh={() => {
            reset.reset();
            refresh();
          }}
        >
          <State user={latest} />
        </StaleNotice>
      )}
      <button
        type="button"
        className="hn-btn primary"
        disabled={reset.isPending}
        onClick={() => reset.mutate({ version: user.version })}
      >
        {t('users.resetConfirm')}
      </button>
    </div>
  );
}

/** 해결한 뒤 자동으로 종결하기까지의 시간 */
function AutoClose() {
  const { data } = useQuery(settingsQuery);
  return data ? <AutoCloseForm key={data.autoCloseHours} hours={data.autoCloseHours} /> : null;
}

function AutoCloseForm({ hours }: { hours: number }) {
  const { t } = useTranslation('admin');
  const days = hours % 24 === 0;
  const [unit, setUnit] = useState(days ? 24 : 1);
  const [value, setValue] = useState(days ? hours / 24 : hours);
  const save = useMutation({
    // 그 사이 다른 관리자가 바꿨으면 서버가 거부하고, 화면은 새 값으로 바뀐다.
    mutationFn: () =>
      apiSend('PATCH', '/api/settings', { autoCloseHours: value * unit, from: hours }),
  });
  return (
    <div className="mt-4">
      <Panel title={t('settings.title')} icon={Timer}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <p className="text-sm">{t('settings.lead')}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field
              label={t('settings.every')}
              type="number"
              min={1}
              max={MAX_AUTO_CLOSE_HOURS / unit}
              step={1}
              value={value || ''}
              onChange={(e) => setValue(e.currentTarget.valueAsNumber || 0)}
              className="w-32"
              required
            />
            <Field label={t('settings.unit')} className="w-28">
              {(control) => (
                <select
                  {...control}
                  className="hn-input"
                  value={unit}
                  onChange={(e) => setUnit(Number(e.currentTarget.value))}
                >
                  <option value={1}>{t('settings.HOUR')}</option>
                  <option value={24}>{t('settings.DAY')}</option>
                </select>
              )}
            </Field>
            <button
              type="submit"
              className="hn-btn"
              disabled={save.isPending || value * unit === hours}
            >
              {t('save', { ns: 'common' })}
            </button>
          </div>
          <FormError error={save.error} />
        </form>
      </Panel>
    </div>
  );
}

/** 직원 화면의 "인터넷을 끊고 전화"에 나오는 번호 */
function HelpPhone() {
  const { data } = useQuery(settingsQuery);
  return data ? <HelpPhoneForm key={data.helpPhone ?? ''} from={data.helpPhone} /> : null;
}

function HelpPhoneForm({ from }: { from: string | null }) {
  const { t } = useTranslation('admin');
  const [value, setValue] = useState(from ?? '');
  const save = useMutation({
    mutationFn: () => apiSend('PATCH', '/api/settings/help-phone', { helpPhone: value, from }),
  });
  return (
    <div className="mt-4">
      <Panel title={t('helpPhone.title')} icon={Phone}>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save.mutate();
          }}
        >
          <p className="text-sm">{t('helpPhone.lead')}</p>
          <div className="flex flex-wrap items-end gap-2">
            <Field
              label={t('helpPhone.phone')}
              value={value}
              maxLength={50}
              autoComplete="off"
              onChange={(e) => setValue(e.currentTarget.value)}
            />
            <button
              type="submit"
              className="hn-btn"
              disabled={save.isPending || value.trim() === (from ?? '')}
            >
              {t('save', { ns: 'common' })}
            </button>
          </div>
          {!from && <p className="text-xs text-fg-2">{t('helpPhone.empty')}</p>}
          <FormError error={save.error} />
        </form>
      </Panel>
    </div>
  );
}
