import {
  AI_PLATFORMS,
  type AiPlatform,
  BLOCK_REASONS,
  type BlockListQuery,
  can,
  type DeviceCreated,
  type DeviceRow,
  deviceCreated,
  SKILL_DECISIONS,
  SKILL_STATUSES,
  type SkillListQuery,
  type SkillRow,
  type SkillStatus,
  type UserRole,
  verdictOf,
} from '@itoc/shared';
import {
  type UseMutationResult,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useBlocker } from '@tanstack/react-router';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { blocksQuery, devicesQuery, downloadGuard, GUARDS, skillsQuery } from '@/lib/ai';
import { apiSend } from '@/lib/api';
import { Dialog } from './dialog';
import { EmptyState } from './empty-state';
import { FilterSelect } from './filters';
import { Field, FormError } from './form';
import { Pager } from './pager';
import { StaleNotice } from './stale-notice';
import { Time } from './ticket-bits';

const TONE: Record<SkillStatus, string> = {
  PENDING: 'warn',
  APPROVED: 'ok',
  REJECTED: 'err',
  REVOKED: '',
};

function Hash({ value }: { value: string }) {
  return (
    <span className="font-mono text-xs" translate="no" title={value}>
      {value.slice(0, 12)}
    </span>
  );
}

function Found({ skill }: { skill: SkillRow }) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  if (skill.reasons.length === 0)
    return <span className="text-fg-2">{t('skill.nothingFound')}</span>;
  return (
    <ul className="m-0 list-none p-0">
      {skill.reasons.map((r) => (
        <li key={r}>{te(`aiReason.${r}`)}</li>
      ))}
    </ul>
  );
}

export function Skills({
  search,
  role,
  onSearch,
}: {
  search: SkillListQuery;
  role: UserRole;
  onSearch: (next: Partial<SkillListQuery>) => void;
}) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { data, error, isFetching } = useQuery(skillsQuery(search));
  const [deciding, setDeciding] = useState<SkillRow | null>(null);
  const latest = data?.items.find((s) => s.id === deciding?.id);
  return (
    <>
      <p className="mb-3 text-sm text-fg-2">
        {t('skill.lead')} {!can(role, 'ai.manage') && t('skill.askLead')}
      </p>
      <div className="hn-panel">
        <div className="grid grid-cols-2 gap-2 border-b border-line p-3 md:grid-cols-4">
          <FilterSelect
            label={t('staff.state')}
            value={search.status}
            onChange={(v) => onSearch({ status: SKILL_STATUSES.find((s) => s === v) })}
            options={SKILL_STATUSES.map((s) => [
              s,
              `${te(`skillStatus.${s}`)} (${data?.counts[s] ?? 0})`,
            ])}
          />
        </div>
        <FormError error={error} />
        <div className="hn-table-wrap" aria-busy={isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('staff.state')}</th>
                <th scope="col">{t('skill.name')}</th>
                <th scope="col">{t('skill.found')}</th>
                <th scope="col">{t('skill.requestedFrom')}</th>
                <th scope="col">{t('skill.decision')}</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((s) => (
                <tr key={s.id}>
                  <td>
                    <span className={`hn-badge ${TONE[s.status]}`}>
                      {te(`skillStatus.${s.status}`)}
                    </span>
                  </td>
                  <td data-label={t('skill.name')}>
                    <b className="break-all" translate="no">
                      {s.name}
                    </b>
                    <br />
                    <Hash value={s.hash} />{' '}
                    <span className="text-xs text-fg-2">
                      {t('skill.files')} {s.fileCount}
                    </span>
                  </td>
                  <td data-label={t('skill.found')}>
                    <Found skill={s} />
                  </td>
                  <td data-label={t('skill.requestedFrom')}>
                    <span translate="no">{s.deviceName}</span> <Time value={s.createdAt} />
                    {s.note && <p className="text-xs text-fg-2">{s.note}</p>}
                  </td>
                  <td data-label={t('skill.decision')}>
                    {s.decidedAt && (
                      <p className="text-xs text-fg-2">
                        <span translate="no">{s.decidedBy}</span> <Time value={s.decidedAt} />
                        <br />
                        {s.decisionNote}
                      </p>
                    )}
                    {can(role, 'ai.manage') && (
                      <button type="button" className="hn-btn sm" onClick={() => setDeciding(s)}>
                        {t('skill.decide')}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.items.length === 0 && <EmptyState>{t('skill.none')}</EmptyState>}
        {data && (
          <Pager
            page={search.page}
            pageSize={search.pageSize}
            total={data.total}
            onPage={(page) => onSearch({ page })}
          />
        )}
      </div>
      <Dialog open={deciding !== null} title={t('skill.title')} onClose={() => setDeciding(null)}>
        {deciding && (
          <Decide
            key={`${deciding.id}-${deciding.version}`}
            skill={deciding}
            latest={latest}
            onReload={setDeciding}
            onDone={() => setDeciding(null)}
          />
        )}
      </Dialog>
    </>
  );
}

function Decide({
  skill,
  latest,
  onReload,
  onDone,
}: {
  skill: SkillRow;
  latest: SkillRow | undefined;
  onReload: (skill: SkillRow) => void;
  onDone: () => void;
}) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const queryClient = useQueryClient();
  const decide = useMutation({
    mutationFn: (body: { status: SkillStatus; note: string }) =>
      apiSend('POST', `/api/ai/skills/${skill.id}/decision`, { ...body, version: skill.version }),
    onSuccess: onDone,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['ai'] }),
  });
  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const { submitter } = e.nativeEvent as SubmitEvent;
    const status = SKILL_STATUSES.find((s) => s === submitter?.getAttribute('value'));
    const note = String(new FormData(e.currentTarget).get('note')).trim();
    if (status) decide.mutate({ status, note });
  };
  return (
    <form className="grid gap-3" onSubmit={onSubmit}>
      {latest && latest.version !== skill.version && (
        <StaleNotice onRefresh={() => onReload(latest)} />
      )}
      <div>
        <b className="break-all" translate="no">
          {skill.name}
        </b>
        <p className="font-mono text-xs break-all" translate="no">
          {skill.hash}
        </p>
      </div>
      <Found skill={skill} />
      {verdictOf(skill.reasons) === 'DANGER' && (
        <p className="hn-guard err text-sm">{t('skill.danger')}</p>
      )}
      <p className="hn-guard warn text-sm">{t('skill.check')}</p>
      <Field label={t('skill.why')} hint={t('skill.whyHint')} required>
        {(control) => (
          <textarea
            {...control}
            name="note"
            className="hn-input"
            rows={3}
            maxLength={300}
            required
          />
        )}
      </Field>
      <FormError error={decide.error} />
      <div className="flex flex-wrap justify-end gap-2">
        {SKILL_DECISIONS[skill.status].map((s) => (
          <button
            key={s}
            type="submit"
            value={s}
            className={`hn-btn ${s === 'APPROVED' ? 'primary' : ''}`}
            disabled={decide.isPending}
          >
            {te(`skillStatus.${s}`)}
          </button>
        ))}
      </div>
    </form>
  );
}

export function Blocks({
  search,
  onSearch,
}: {
  search: BlockListQuery;
  onSearch: (next: Partial<BlockListQuery>) => void;
}) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { data, error, isFetching } = useQuery(blocksQuery(search));
  const { data: devices } = useQuery(devicesQuery);
  return (
    <>
      <p className="mb-3 text-sm text-fg-2">{t('block.lead')}</p>
      <div className="hn-panel">
        <div className="grid grid-cols-2 gap-2 border-b border-line p-3 md:grid-cols-4">
          <FilterSelect
            label={t('block.reason')}
            value={search.reason}
            onChange={(v) => onSearch({ reason: BLOCK_REASONS.find((r) => r === v) })}
            options={BLOCK_REASONS.map((r) => [r, te(`blockReason.${r}`)])}
          />
          <FilterSelect
            label={t('block.device')}
            value={search.deviceId}
            onChange={(v) => onSearch({ deviceId: v ? Number(v) : undefined })}
            options={devices?.map((d) => [d.id, d.name]) ?? []}
            isName
          />
          <Field
            label={t('block.from')}
            type="date"
            value={search.from ?? ''}
            max={search.to}
            onChange={(e) => onSearch({ from: e.currentTarget.value || undefined })}
          />
          <Field
            label={t('block.to')}
            type="date"
            value={search.to ?? ''}
            min={search.from}
            onChange={(e) => onSearch({ to: e.currentTarget.value || undefined })}
          />
        </div>
        <FormError error={error} />
        <div className="hn-table-wrap" aria-busy={isFetching}>
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('staff.state')}</th>
                <th scope="col">{t('block.when')}</th>
                <th scope="col">{t('block.reason')}</th>
                <th scope="col">{t('skill.name')}</th>
                <th scope="col">{t('block.tool')}</th>
                <th scope="col">{t('block.device')}</th>
              </tr>
            </thead>
            <tbody>
              {data?.items.map((b) => (
                <tr key={b.id} data-testid="block">
                  <td>
                    <span className="hn-badge err">{t('block.badge')}</span>
                  </td>
                  <td data-label={t('block.when')}>
                    <Time value={b.occurredAt} />
                  </td>
                  <td data-label={t('block.reason')} className="font-semibold">
                    {te(`blockReason.${b.reason}`)}
                  </td>
                  <td data-label={t('skill.name')} translate="no" className="break-all">
                    {b.skillName ?? '-'} {b.skillHash && <Hash value={b.skillHash} />}
                  </td>
                  <td data-label={t('block.tool')}>{te(`blockTool.${b.tool}`)}</td>
                  <td data-label={t('block.device')} translate="no">
                    {b.deviceName}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.items.length === 0 && (
          <EmptyState>
            {t('block.none')} {t('block.noneHint')}
          </EmptyState>
        )}
        {data && (
          <Pager
            page={search.page}
            pageSize={search.pageSize}
            total={data.total}
            onPage={(page) => onSearch({ page })}
          />
        )}
      </div>
    </>
  );
}

// 문지기는 http 주소를 거절한다. 개발 서버로 시험할 때만 허락하는 말을 붙인다.
const plain = location.protocol === 'http:';
const RUN: Record<AiPlatform, string> = {
  WINDOWS: `powershell -ExecutionPolicy Bypass -File .\\${GUARDS.WINDOWS} install${plain ? ' -AllowHttp' : ''}`,
  LINUX: `python3 ${GUARDS.LINUX} install${plain ? ' --allow-http' : ''}`,
};

export function Devices({ role }: { role: UserRole }) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const { data, error } = useQuery(devicesQuery);
  const [open, setOpen] = useState(false);
  const [revoking, setRevoking] = useState<DeviceRow | null>(null);
  const queryClient = useQueryClient();
  const create = useMutation({
    mutationFn: (body: { name: string; platform: AiPlatform }) =>
      apiSend('POST', '/api/ai/devices', body, deviceCreated),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['ai', 'devices'] }),
  });
  // 토큰은 다시 볼 수 없다. 적었다고 누를 때까지 창을 닫지 않고, 뒤로 가거나 새로 고치는 것도 막는다.
  const showing = create.isPending || create.data !== undefined;
  useBlocker({
    disabled: !showing,
    // 로그인이 끝나 로그인 화면으로 보내는 것까지 막지는 않는다.
    shouldBlockFn: ({ action }) => action === 'BACK' || action === 'FORWARD' || action === 'GO',
    enableBeforeUnload: true,
  });
  const manage = can(role, 'ai.manage');
  return (
    <>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <p className="max-w-3xl text-sm text-fg-2">
          {t('device.lead')} {t('device.seenNote')}
        </p>
        {manage && (
          <button type="button" className="hn-btn primary" onClick={() => setOpen(true)}>
            {t('device.add')}
          </button>
        )}
      </div>
      <div className="hn-panel">
        <FormError error={error} />
        <div className="hn-table-wrap">
          <table className="hn-table stack">
            <thead>
              <tr>
                <th scope="col">{t('device.name')}</th>
                <th scope="col">{t('device.platform')}</th>
                <th scope="col">{t('device.seen')}</th>
                <th scope="col">{t('device.blocks')}</th>
                <th scope="col">{t('device.version')}</th>
                {manage && <th scope="col">{t('device.token')}</th>}
              </tr>
            </thead>
            <tbody>
              {data?.map((d) => (
                <tr key={d.id}>
                  <td className="font-semibold break-all" translate="no">
                    {d.name}
                  </td>
                  <td data-label={t('device.platform')}>{te(`aiPlatform.${d.platform}`)}</td>
                  <td data-label={t('device.seen')}>
                    {d.lastSeenAt ? (
                      <Time value={d.lastSeenAt} />
                    ) : (
                      <span className="text-fg-2">{t('device.never')}</span>
                    )}
                  </td>
                  <td data-label={t('device.blocks')}>{d.blockCount}</td>
                  <td data-label={t('device.version')}>{d.guardVersion ?? '-'}</td>
                  {manage && (
                    <td data-label={t('device.token')}>
                      {d.revokedAt ? (
                        <span className="hn-badge">{t('device.revoked')}</span>
                      ) : (
                        <button type="button" className="hn-btn sm" onClick={() => setRevoking(d)}>
                          {t('device.revoke')}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data?.length === 0 && <EmptyState>{t('device.none')}</EmptyState>}
      </div>
      <Dialog
        open={open}
        title={t('device.add')}
        locked={showing}
        onClose={() => {
          setOpen(false);
          create.reset();
        }}
      >
        {open && (
          <Register
            create={create}
            onDone={() => {
              setOpen(false);
              create.reset();
            }}
          />
        )}
      </Dialog>
      <Dialog open={revoking !== null} title={t('device.revoke')} onClose={() => setRevoking(null)}>
        {revoking && <Revoke device={revoking} onDone={() => setRevoking(null)} />}
      </Dialog>
    </>
  );
}

function Revoke({ device, onDone }: { device: DeviceRow; onDone: () => void }) {
  const { t } = useTranslation('ai');
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => apiSend('POST', `/api/ai/devices/${device.id}/revoke`, {}),
    onSuccess: onDone,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['ai'] }),
  });
  return (
    <div className="grid gap-3">
      <p>{t('device.revokeSure', { name: device.name })}</p>
      <FormError error={revoke.error} />
      <button
        type="button"
        className="hn-btn primary justify-self-end"
        disabled={revoke.isPending}
        onClick={() => revoke.mutate()}
      >
        {t('device.revoke')}
      </button>
    </div>
  );
}

function Register({
  create,
  onDone,
}: {
  create: UseMutationResult<DeviceCreated, Error, { name: string; platform: AiPlatform }>;
  onDone: () => void;
}) {
  const { t } = useTranslation('ai');
  const { t: te } = useTranslation('enums');
  const [platform, setPlatform] = useState<AiPlatform>('WINDOWS');
  const download = useMutation({ mutationFn: () => downloadGuard(platform) });
  if (create.data)
    return (
      <div className="grid gap-3">
        <p className="hn-guard warn">{t('device.created')}</p>
        <Field label={t('device.token')} hint={t('device.tokenHint')}>
          {(control) => (
            <input
              {...control}
              className="hn-input font-mono"
              readOnly
              value={create.data.token}
              data-testid="device-token"
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </Field>
        <button
          type="button"
          className="hn-btn primary justify-self-start"
          disabled={download.isPending}
          onClick={() => download.mutate()}
        >
          {t('device.download')} ({te(`aiPlatform.${platform}`)})
        </button>
        <FormError error={download.error} />
        <Field label={t('device.run')} hint={t('device.runHint')}>
          {(control) => (
            <input
              {...control}
              className="hn-input font-mono text-xs"
              readOnly
              value={RUN[platform]}
              onFocus={(e) => e.currentTarget.select()}
            />
          )}
        </Field>
        <button
          type="button"
          className="hn-btn justify-self-end"
          data-testid="token-copied"
          onClick={onDone}
        >
          {t('device.done')}
        </button>
      </div>
    );
  return (
    <form
      className="grid gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get('name')).trim();
        create.mutate({ name, platform });
      }}
    >
      <Field
        label={t('device.name')}
        hint={t('device.nameHint')}
        name="name"
        maxLength={60}
        required
      />
      <Field label={t('device.platform')}>
        {(control) => (
          <select
            {...control}
            className="hn-input"
            value={platform}
            onChange={(e) =>
              setPlatform(AI_PLATFORMS.find((p) => p === e.currentTarget.value) ?? 'WINDOWS')
            }
          >
            {AI_PLATFORMS.map((p) => (
              <option key={p} value={p}>
                {te(`aiPlatform.${p}`)}
              </option>
            ))}
          </select>
        )}
      </Field>
      <FormError error={create.error} />
      <button type="submit" className="hn-btn primary justify-self-end" disabled={create.isPending}>
        {t('device.add')}
      </button>
    </form>
  );
}
