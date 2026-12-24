import {
  type Category,
  employeeHint,
  intakeCreated,
  type IntakeContext,
  type IntakeRequest,
  MAX_ATTACHMENTS,
  type MyAsset,
  splitProblem,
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
  Wifi,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RememberField } from '@/components/access-form';
import { FailedFiles, FileField } from '@/components/file-field';
import { Field, FormError } from '@/components/form';
import { MyRequests } from '@/components/my-requests';
import { Panel } from '@/components/panel';
import { ApiError, apiSend } from '@/lib/api';
import { type FailedFile, uploadFiles } from '@/lib/files';
import { intakeContextQuery, newRetryKey } from '@/lib/intake';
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
  const [department, setDepartment] = useState('');
  const [problem, setProblem] = useState('');
  const [pickedCategory, setPickedCategory] = useState<number | null>(null);
  const [pickedDevices, setPickedDevices] = useState<number[] | null>(null);
  const [files, setFiles] = useState<File[]>([]);

  const lookup = useMutation({
    mutationFn: (employeeNo: string) =>
      apiSend('POST', '/api/intake/employee', { employeeNo }, employeeHint),
    onSuccess: (found) => setDepartment((now) => now || (found.departmentName ?? '')),
  });
  const thisPc = context.device ? [{ ...context.device, shared: false }] : [];
  const devices = lookup.data?.devices ?? context.owner?.devices ?? thisPc;

  const suggested = suggestCategory(problem, context.categories);
  const fallback = context.categories.at(-1); // 마지막이 '기타'
  const category = context.categories.find((c) => c.id === pickedCategory) ?? suggested ?? fallback;
  // 미리 고르는 것은 사번으로 찾은 장비뿐이다. 접속 주소로 추정한 장비는 접힌 곳에 있어 본인이 직접 고른다.
  const deviceIds =
    pickedDevices ?? (lookup.data ? suggestDevices(category, devices, context.device?.id) : []);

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
  // 응답을 못 받아 똑같이 다시 보낼 때만 같은 값을 쓴다. 내용이 바뀌면 새 접수이므로 새 값이 된다.
  const sent = useRef({ content: '', retryKey: '' });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const value = (name: string) => String(form.get(name) ?? '');
        const body = {
          formToken: context.formToken,
          name: value('name'),
          departmentName: department,
          employeeNo: value('employeeNo').trim() || undefined,
          ...splitProblem(problem),
          categoryId: category?.id ?? 0,
          assetIds: deviceIds.filter((id) => devices.some((d) => d.id === id)),
          contactPhone: value('contactPhone'),
          locationText: value('locationText'),
          isSensitive: form.has('isSensitive'),
          remember: form.has('remember'),
          confirmDuplicate: duplicate,
        };
        const content = JSON.stringify(body);
        if (sent.current.content !== content) sent.current = { content, retryKey: newRetryKey() };
        submit.mutate({ ...body, retryKey: sent.current.retryKey });
      }}
    >
      <Panel title={t('nav.new')} icon={Send}>
        <div className="grid gap-5">
          <div className="hn-grid c2">
            <Field
              label={t('location')}
              name="locationText"
              hint={t('locationHint')}
              maxLength={200}
              required
            />
            <Field
              label={t('department')}
              hint={t('departmentHint')}
              list="departments"
              value={department}
              onChange={(e) => setDepartment(e.currentTarget.value)}
              maxLength={50}
              autoComplete="off"
              required
            />
            <datalist id="departments" translate="no">
              {context.departments.map((d) => (
                <option key={d.id}>{d.name}</option>
              ))}
            </datalist>
            <Field label={t('name')} name="name" maxLength={50} autoComplete="name" required />
            <Field
              label={t('phone')}
              name="contactPhone"
              hint={t('phoneHint')}
              maxLength={50}
              autoComplete="tel-extension"
            />
          </div>

          <Field label={t('problem')} hint={t('problemHint')} required>
            {(control) => (
              <textarea
                {...control}
                className="hn-input"
                rows={3}
                maxLength={10_000}
                value={problem}
                onChange={(e) => setProblem(e.currentTarget.value)}
                required
              />
            )}
          </Field>
          {category?.requiresIdentityCheck && (
            <p className="hn-guard warn text-sm">{t('identityNotice')}</p>
          )}

          <details>
            <summary className="cursor-pointer text-sm font-semibold">{t('more')}</summary>
            <div className="mt-3 grid gap-5">
              <div className="grid gap-2">
                <Field
                  label={t('employeeNo')}
                  name="employeeNo"
                  hint={t('employeeNoHint')}
                  autoComplete="off"
                  maxLength={30}
                  onChange={() => {
                    lookup.reset();
                    setPickedDevices(null);
                  }}
                  onBlur={(e) => {
                    const value = e.currentTarget.value.trim();
                    if (value && lookup.isIdle) lookup.mutate(value);
                  }}
                />
                <div role="status" className="text-sm empty:hidden">
                  {lookup.isPending && t('checking')}
                  {lookup.data && (
                    <span className="inline-flex items-center gap-1.5 font-semibold" translate="no">
                      <CircleCheck className="hn-i text-ok" aria-hidden />
                      {lookup.data.maskedName} {lookup.data.departmentName}
                    </span>
                  )}
                </div>
                <FormError error={lookup.error} />
              </div>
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
                  {context.device && !lookup.data && (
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
