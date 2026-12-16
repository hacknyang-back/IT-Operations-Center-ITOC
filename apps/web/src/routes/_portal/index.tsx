import {
  type Category,
  type EmployeeHint,
  employeeHint,
  intakeCreated,
  type IntakeContext,
  type IntakeRequest,
  MAX_ATTACHMENTS,
  type MyAsset,
  suggestCategory,
} from '@itoc/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import {
  AppWindow,
  CircleCheck,
  CircleHelp,
  Copy,
  KeyRound,
  Laptop,
  type LucideIcon,
  Printer,
  Send,
  UserRound,
  Wifi,
} from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RememberField } from '@/components/access-form';
import { FailedFiles, FileField } from '@/components/file-field';
import { Field, FormError } from '@/components/form';
import { MyRequests } from '@/components/my-requests';
import { Panel } from '@/components/panel';
import { ApiError, apiSend } from '@/lib/api';
import { type FailedFile, uploadFiles } from '@/lib/files';
import { intakeContextQuery } from '@/lib/intake';
import { categoryLabel } from '@/lib/labels';

export const Route = createFileRoute('/_portal/')({ component: NewRequest });

const CATEGORY_ICONS: Record<string, LucideIcon> = {
  PC: Laptop,
  NETWORK: Wifi,
  SOFTWARE: AppWindow,
  PRINTER: Printer,
  ACCOUNT: KeyRound,
};

interface Done {
  ticketNo: string;
  accessCode: string;
  failed: FailedFile[];
}

function NewRequest() {
  const { t } = useTranslation('portal');
  const context = useQuery(intakeContextQuery);
  const [done, setDone] = useState<Done | null>(null);

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('lead')}</p>
        </div>
      </div>
      <div className="hn-grid main-side">
        {done ? (
          <Receipt
            done={done}
            onAnother={() => {
              setDone(null);
              void context.refetch();
            }}
          />
        ) : (
          <div>
            <FormError error={context.error} />
            {context.data && (
              <RequestForm
                // 새 토큰을 받으면 양식도 새로 시작한다. 만료로 다시 받은 경우는 입력을 지우지 않는다.
                context={context.data}
                onExpired={() => void context.refetch()}
                onDone={setDone}
              />
            )}
          </div>
        )}
        <MyRequests />
      </div>
    </>
  );
}

type Who = 'DEVICE' | 'EMPLOYEE_NO' | 'NAME';

/** 유형에 맞는 장비를 미리 골라 둔다. 요청자가 손대면 그 선택을 따른다. */
function suggestDevices(
  category: Category | undefined,
  devices: readonly MyAsset[],
  here?: number,
) {
  if (category?.code === 'PRINTER') {
    const printers = devices.filter((d) => d.type === 'PRINTER');
    return printers.length === 1 ? printers.map((d) => d.id) : [];
  }
  if (!['PC', 'NETWORK', 'SOFTWARE'].includes(category?.code ?? '')) return [];
  const own = devices.filter((d) => !d.shared && ['LAPTOP', 'DESKTOP'].includes(d.type));
  const pick = own.find((d) => d.id === here) ?? own[0];
  return pick ? [pick.id] : [];
}

function RequestForm({
  context,
  onExpired,
  onDone,
}: {
  context: IntakeContext;
  onExpired: () => void;
  onDone: (done: Done) => void;
}) {
  const { t } = useTranslation('portal');
  const [who, setWho] = useState<Who>(context.owner ? 'DEVICE' : 'EMPLOYEE_NO');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [pickedCategory, setPickedCategory] = useState<number | null>(null);
  const [pickedDevices, setPickedDevices] = useState<number[] | null>(null);
  const [files, setFiles] = useState<File[]>([]);

  const lookup = useMutation({
    mutationFn: (employeeNo: string) =>
      apiSend('POST', '/api/intake/employee', { employeeNo }, employeeHint),
  });
  const hint: EmployeeHint | null | undefined =
    who === 'DEVICE' ? context.owner : who === 'EMPLOYEE_NO' ? lookup.data : null;
  // 대장에 없는 사람도 지금 쓰는 PC는 고를 수 있다.
  const devices = hint?.devices ?? (context.device ? [{ ...context.device, shared: false }] : []);

  const suggested = suggestCategory(`${title} ${description}`, context.categories);
  const fallback = context.categories.at(-1); // 마지막이 '기타'
  const category = context.categories.find((c) => c.id === pickedCategory) ?? suggested ?? fallback;
  const deviceIds = pickedDevices ?? suggestDevices(category, devices, context.device?.id);

  const submit = useMutation({
    mutationFn: async (body: IntakeRequest): Promise<Done> => {
      const created = await apiSend('POST', '/api/intake/tickets', body, intakeCreated);
      const failed = await uploadFiles(
        `/api/intake/tickets/${created.ticketNo}/attachments`,
        files,
      );
      return { ...created, failed };
    },
    onSuccess: onDone,
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'FORM_EXPIRED') onExpired();
    },
  });
  const duplicate = submit.error instanceof ApiError && submit.error.code === 'DUPLICATE_REQUEST';

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const value = (name: string) => String(form.get(name) ?? '');
        submit.mutate({
          formToken: context.formToken,
          requester:
            who === 'DEVICE'
              ? { by: 'DEVICE' }
              : who === 'EMPLOYEE_NO'
                ? { by: 'EMPLOYEE_NO', employeeNo: value('employeeNo') }
                : {
                    by: 'NAME',
                    name: value('name'),
                    departmentId: Number(value('departmentId')) || undefined,
                  },
          title,
          description,
          categoryId: category?.id ?? 0,
          assetIds: deviceIds.filter((id) => devices.some((d) => d.id === id)),
          contactPhone: value('contactPhone'),
          locationText: value('locationText'),
          isSensitive: form.has('isSensitive'),
          remember: form.has('remember'),
          confirmDuplicate: duplicate,
        });
      }}
    >
      <Panel title={t('nav.new')} icon={Send}>
        <div className="grid gap-5">
          <fieldset className="m-0 grid gap-2 border-0 p-0">
            <legend className="mb-1 p-0 text-sm font-semibold">{t('who.label')}</legend>
            {who === 'DEVICE' && context.owner && (
              <div className="hn-guard flex-wrap items-center">
                <UserRound className="hn-i" aria-hidden />
                <span className="min-w-0 flex-1">
                  <b translate="no">{context.owner.maskedName}</b>{' '}
                  <span translate="no">{context.owner.departmentName}</span>
                  <span className="block text-sm text-fg-2">{t('who.device')}</span>
                </span>
                <button
                  type="button"
                  className="hn-btn sm"
                  onClick={() => {
                    setWho('EMPLOYEE_NO');
                    setPickedDevices(null);
                  }}
                >
                  {t('who.change')}
                </button>
              </div>
            )}
            {who === 'EMPLOYEE_NO' && (
              <>
                <Field
                  label={t('who.employeeNo')}
                  name="employeeNo"
                  hint={t('who.employeeNoHint')}
                  autoComplete="off"
                  maxLength={30}
                  required
                  onChange={() => lookup.reset()}
                  onBlur={(e) => {
                    const value = e.currentTarget.value.trim();
                    if (value && lookup.isIdle) lookup.mutate(value);
                  }}
                />
                <div role="status" className="text-sm empty:hidden">
                  {lookup.isPending && t('who.checking')}
                  {lookup.data && (
                    <span className="inline-flex items-center gap-1.5 font-semibold" translate="no">
                      <CircleCheck className="hn-i text-ok" aria-hidden />
                      {lookup.data.maskedName} {lookup.data.departmentName}
                    </span>
                  )}
                </div>
                <FormError error={lookup.error} />
                <TextButton onClick={() => setWho('NAME')}>{t('who.noNumber')}</TextButton>
              </>
            )}
            {who === 'NAME' && (
              <>
                <div className="hn-grid c2">
                  <Field label={t('who.name')} name="name" maxLength={50} required />
                  <Field label={t('who.department')}>
                    {(control) => (
                      <select {...control} name="departmentId" className="hn-input">
                        <option value="">{t('who.departmentNone')}</option>
                        {context.departments.map((d) => (
                          <option key={d.id} value={d.id} translate="no">
                            {d.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </Field>
                </div>
                <TextButton onClick={() => setWho('EMPLOYEE_NO')}>{t('who.useNumber')}</TextButton>
              </>
            )}
          </fieldset>

          <Field
            label={t('symptom')}
            hint={t('symptomHint')}
            value={title}
            onChange={(e) => setTitle(e.currentTarget.value)}
            maxLength={200}
            autoComplete="off"
            required
          />

          <fieldset className="m-0 border-0 p-0">
            <legend className="mb-2 p-0 text-sm font-semibold">{t('category')}</legend>
            <div className="flex flex-wrap gap-2">
              {context.categories.map((c) => {
                const Icon = CATEGORY_ICONS[c.code] ?? CircleHelp;
                return (
                  <label key={c.id} className="itoc-choice">
                    <input
                      type="radio"
                      name="category"
                      checked={c.id === category?.id}
                      onChange={() => setPickedCategory(c.id)}
                    />
                    <Icon className="hn-i" aria-hidden />
                    {categoryLabel(c.code, c.name)}
                  </label>
                );
              })}
            </div>
            {pickedCategory === null && suggested && (
              <p className="mt-1.5 text-xs text-fg-2">{t('categoryAuto')}</p>
            )}
            {category?.requiresIdentityCheck && (
              <p className="hn-guard warn mt-2 text-sm">{t('identityNotice')}</p>
            )}
          </fieldset>

          {devices.length > 0 && (
            <fieldset className="m-0 border-0 p-0">
              <legend className="mb-2 p-0 text-sm font-semibold">{t('device')}</legend>
              <div className="flex flex-wrap gap-2">
                {devices.map((d) => (
                  <label key={d.id} className="itoc-choice">
                    <input
                      type="checkbox"
                      checked={deviceIds.includes(d.id)}
                      onChange={(e) =>
                        setPickedDevices(
                          e.currentTarget.checked
                            ? [...deviceIds, d.id]
                            : deviceIds.filter((id) => id !== d.id),
                        )
                      }
                    />
                    <span>
                      {t(`assetType.${d.type}`, { ns: 'enums' })}{' '}
                      <span translate="no">
                        {d.manufacturer} {d.model}
                      </span>{' '}
                      <span className="text-xs text-fg-2">
                        <span translate="no">{d.assetTag}</span>
                        {d.shared && ` · ${t('sharedPrinter')}`}
                      </span>
                    </span>
                  </label>
                ))}
              </div>
              {context.device && who === 'DEVICE' && (
                <p className="mt-1.5 text-xs text-fg-2">{t('deviceGuess')}</p>
              )}
            </fieldset>
          )}

          <FileField
            label={t('files')}
            hint={t('filesHint')}
            files={files}
            onChange={(next) => setFiles(next.slice(0, MAX_ATTACHMENTS))}
          />

          <details>
            <summary className="cursor-pointer text-sm font-semibold">{t('more')}</summary>
            <div className="mt-3 grid gap-4">
              <Field label={t('description')}>
                {(control) => (
                  <textarea
                    {...control}
                    className="hn-input"
                    rows={4}
                    maxLength={10_000}
                    value={description}
                    onChange={(e) => setDescription(e.currentTarget.value)}
                  />
                )}
              </Field>
              <div className="hn-grid c2">
                <Field label={t('phone')} name="contactPhone" maxLength={50} autoComplete="tel" />
                <Field
                  label={t('location')}
                  name="locationText"
                  hint={t('locationHint')}
                  maxLength={200}
                />
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="isSensitive" className="size-4 accent-brand" />
                {t('sensitive')}
              </label>
            </div>
          </details>

          {/* 대장에 특정 직원이 쓰는 PC로 등록된 경우에만 기본으로 기억한다. 공용 PC일 수 있으면 끈다. */}
          <RememberField defaultChecked={context.owner !== null} />

          <FormError error={submit.error} />
          <button type="submit" className="hn-btn primary" disabled={submit.isPending}>
            {submit.isPending ? t('submitting') : duplicate ? t('submitAnyway') : t('submit')}
          </button>
        </div>
      </Panel>
    </form>
  );
}

function TextButton({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      className="cursor-pointer justify-self-start text-sm text-brand-text underline"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function Receipt({ done, onAnother }: { done: Done; onAnother: () => void }) {
  const { t } = useTranslation('portal');
  const copy = useMutation({
    // HTTPS가 아니면 navigator.clipboard가 없다. 그때는 직접 적으라고 안내한다.
    mutationFn: () =>
      navigator.clipboard.writeText(
        t('done.clipboard', { ticketNo: done.ticketNo, accessCode: done.accessCode }),
      ),
  });
  return (
    <Panel title={t('done.title')} icon={CircleCheck}>
      <div className="grid gap-4" role="status">
        <dl className="m-0 grid gap-3" translate="no">
          <div>
            <dt className="text-sm text-fg-2">{t('done.ticketNo')}</dt>
            <dd className="m-0 font-mono text-xl font-bold">{done.ticketNo}</dd>
          </div>
          <div>
            <dt className="text-sm text-fg-2">{t('done.code')}</dt>
            <dd className="m-0 font-mono text-xl font-bold" data-testid="access-code">
              {done.accessCode}
            </dd>
          </div>
        </dl>
        <p className="hn-guard">{t('done.codeHint')}</p>
        {done.failed.length > 0 && (
          <div className="hn-guard err grid">
            {t('done.filesFailed')}
            <FailedFiles files={done.failed} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="hn-btn" onClick={() => copy.mutate()}>
            <Copy className="hn-i sm" aria-hidden />
            {t('done.copy')}
          </button>
          <Link
            to="/requests/$ticketNo"
            params={{ ticketNo: done.ticketNo }}
            className="hn-btn primary"
          >
            {t('done.view')}
          </Link>
          <button type="button" className="hn-btn ghost" onClick={onAnother}>
            {t('done.another')}
          </button>
        </div>
        {copy.isSuccess && <p className="text-sm">{t('done.copied')}</p>}
        {copy.isError && (
          <p role="alert" className="text-sm text-err">
            {t('done.copyFailed')}
          </p>
        )}
      </div>
    </Panel>
  );
}
