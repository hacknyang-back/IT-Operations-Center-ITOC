import {
  can,
  id,
  type Seat,
  SEAT_COLUMNS,
  SEAT_ROWS,
  type SeatArea,
  type SeatMap,
  seatMatches,
} from '@itoc/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link } from '@tanstack/react-router';
import { MapPin, MapPinned, Pencil, Plus, Search, UserRoundPlus } from 'lucide-react';
import { type PointerEvent, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Dialog } from '@/components/dialog';
import { EmptyState } from '@/components/empty-state';
import { FilterSelect } from '@/components/filters';
import { Field, FormError } from '@/components/form';
import { Facts, Panel } from '@/components/panel';
import { type Option, SearchSelect } from '@/components/search-select';
import { StaleNotice, usePinned } from '@/components/stale-notice';
import { apiSend } from '@/lib/api';
import { placeableAssetsQuery, placeLabel, seatsQuery } from '@/lib/ledger';
import { searchPeople } from '@/lib/tickets';

export const Route = createFileRoute('/_app/seats')({
  validateSearch: z.object({
    area: id.optional().catch(undefined),
    seat: id.optional().catch(undefined),
    department: z.coerce.string().max(50).optional().catch(undefined),
    q: z.coerce.string().max(100).optional().catch(undefined),
  }),
  component: SeatsPage,
});

function SeatsPage() {
  const { data, error } = useQuery(seatsQuery);
  return (
    <>
      <FormError error={error} />
      {data && <Seats map={data} />}
    </>
  );
}

type Cell = Pick<Seat, 'x' | 'y'>;
const at = (a: Cell, b: Cell) => a.x === b.x && a.y === b.y;
const inside = ({ x, y }: Cell) => x >= 0 && x < SEAT_COLUMNS && y >= 0 && y < SEAT_ROWS;
const cells: Cell[] = Array.from({ length: SEAT_COLUMNS * SEAT_ROWS }, (_, i) => ({
  x: i % SEAT_COLUMNS,
  y: Math.floor(i / SEAT_COLUMNS),
}));
const body = ({ label, x, y, employee, assetId, version }: Seat) => ({
  label,
  x,
  y,
  employeeId: employee?.id ?? null,
  assetId,
  version,
});

function Seats({ map }: { map: SeatMap }) {
  const { t } = useTranslation('seats');
  const { user } = Route.useRouteContext();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const queryClient = useQueryClient();
  const writable = can(user.role, 'employee.write');
  const [editing, setEditing] = useState(false);
  const [dialog, setDialog] = useState<'new' | 'edit' | 'delete' | 'fill' | null>(null);
  const set = (change: Partial<typeof search>) =>
    void navigate({ search: { ...search, ...change }, replace: true, resetScroll: false });

  const selected = map.seats.find((s) => s.id === search.seat);
  const q = search.q?.trim() ?? '';
  const finding = q !== '' || search.department !== undefined;
  const found = (s: Seat) =>
    (q === '' || seatMatches(s, q)) &&
    (search.department === undefined || s.employee?.departmentName === search.department);
  const results = finding ? map.seats.filter(found) : [];
  // 층을 고르지 않았으면 찾은 자리가 있는 층을 보인다.
  const area =
    map.areas.find(
      (a) => a.id === (search.area ?? selected?.locationId ?? results[0]?.locationId),
    ) ??
    map.areas.find((a) => map.seats.some((s) => s.locationId === a.id)) ??
    map.areas[0];
  const seats = map.seats.filter((s) => s.locationId === area?.id);
  const taken = (cell: Cell, except?: number) => seats.some((s) => at(s, cell) && s.id !== except);
  const departments = [
    ...new Set(map.seats.flatMap((s) => s.employee?.departmentName ?? [])),
  ].toSorted((a, b) => a.localeCompare(b, 'ko'));
  const areaName = (locationId: number) => {
    const found = map.areas.find((a) => a.id === locationId);
    return found ? placeLabel(found) : '';
  };

  const move = useMutation({
    mutationFn: async ({ seat, x, y }: { seat: Seat } & Cell) => {
      await apiSend('PATCH', `/api/seats/${seat.id}`, { ...body(seat), x, y });
      // 새 배치를 받은 뒤에 끝내야 옛 자리로 돌아갔다가 다시 움직이지 않는다.
      await queryClient.invalidateQueries(seatsQuery);
    },
  });
  const moveTo = (seat: Seat, cell: Cell) => {
    if (move.isPending || at(seat, cell) || !inside(cell) || taken(cell, seat.id)) return;
    move.mutate({ seat, ...cell });
  };

  return (
    <>
      <div className="hn-page-head">
        <div>
          <h1 className="hn-h1">{t('title')}</h1>
          <p className="hn-lead">{t('lead')}</p>
        </div>
        {writable && area && (
          <div className="flex flex-wrap gap-2">
            {editing && (
              <>
                <button
                  type="button"
                  className="hn-btn"
                  disabled={area.unseated === 0}
                  onClick={() => setDialog('fill')}
                >
                  <UserRoundPlus className="hn-i sm" aria-hidden />
                  {t('fill', { count: area.unseated })}
                </button>
                <button type="button" className="hn-btn" onClick={() => setDialog('new')}>
                  <Plus className="hn-i sm" aria-hidden />
                  {t('add')}
                </button>
              </>
            )}
            <button
              type="button"
              className={`hn-btn ${editing ? 'primary' : ''}`}
              onClick={() => setEditing(!editing)}
            >
              <Pencil className="hn-i sm" aria-hidden />
              {editing ? t('editDone') : t('edit')}
            </button>
          </div>
        )}
      </div>

      <div className="hn-panel mb-4 grid grid-cols-2 items-end gap-3 p-3 md:grid-cols-4">
        <Field
          className="col-span-2"
          label={t('search')}
          type="search"
          autoComplete="off"
          placeholder={t('searchHint')}
          maxLength={100}
          value={search.q ?? ''}
          onChange={(e) =>
            set({ q: e.currentTarget.value || undefined, area: undefined, seat: undefined })
          }
        />
        <Field label={t('area')}>
          {(control) => (
            <select
              {...control}
              className="hn-input"
              value={area?.id ?? ''}
              onChange={(e) => set({ area: Number(e.currentTarget.value), seat: undefined })}
            >
              {map.areas.map((a) => (
                <option key={a.id} value={a.id} translate="no">
                  {placeLabel(a)} ({map.seats.filter((s) => s.locationId === a.id).length})
                </option>
              ))}
            </select>
          )}
        </Field>
        <FilterSelect
          label={t('department')}
          value={search.department}
          onChange={(v) => set({ department: v || undefined, area: undefined, seat: undefined })}
          options={departments.map((d) => [d, d])}
          isName
        />
        {finding && (
          <div className="col-span-full grid gap-2 border-t border-line pt-3">
            <p className="text-sm" role="status">
              {t('found', { count: results.length })}
            </p>
            <ul className="m-0 flex max-h-40 list-none flex-wrap gap-2 overflow-auto p-0">
              {results.map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className="hn-btn sm"
                    aria-pressed={s.id === selected?.id}
                    onClick={() => set({ area: s.locationId, seat: s.id })}
                  >
                    <Search className="hn-i sm" aria-hidden />
                    <span translate="no">
                      {s.employee?.name ?? s.devices[0]?.assetTag ?? s.label} ·{' '}
                      {areaName(s.locationId)} {s.label}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <FormError error={move.error} />
      <div className="hn-grid main-side">
        <Panel
          title={area ? placeLabel(area) : t('title')}
          icon={MapPinned}
          meta={t('count', {
            seats: seats.length,
            people: seats.filter((s) => s.employee).length,
          })}
          flush
        >
          {editing && <p className="px-4 pt-3 text-sm text-fg-2">{t('editHint')}</p>}
          <p className="sr-only" role="status">
            {move.isSuccess &&
              move.variables &&
              t('moved', {
                label: move.variables.seat.label,
                x: move.variables.x + 1,
                y: move.variables.y + 1,
              })}
          </p>
          {seats.length === 0 ? (
            <EmptyState>{t('empty')}</EmptyState>
          ) : (
            <Grid
              seats={seats.map((s) =>
                move.isPending && move.variables.seat.id === s.id
                  ? { ...s, x: move.variables.x, y: move.variables.y }
                  : s,
              )}
              selected={selected?.id}
              found={finding ? found : null}
              editing={editing}
              onSelect={(seat) => set({ area: seat.locationId, seat: seat.id })}
              onMove={moveTo}
              isFree={(cell) => inside(cell) && !taken(cell)}
            />
          )}
        </Panel>
        <Panel title={t('detail')} icon={MapPin}>
          {selected ? (
            <Detail seat={selected} area={areaName(selected.locationId)}>
              {editing && (
                <div className="flex flex-wrap gap-2 border-t border-line pt-3">
                  <button type="button" className="hn-btn" onClick={() => setDialog('edit')}>
                    {t('editSeat')}
                  </button>
                  <button
                    type="button"
                    className="hn-btn danger"
                    onClick={() => setDialog('delete')}
                  >
                    {t('delete')}
                  </button>
                </div>
              )}
            </Detail>
          ) : (
            <p className="text-sm text-fg-2">{t('pick')}</p>
          )}
        </Panel>
      </div>

      <Dialog
        open={
          dialog !== null &&
          area !== undefined &&
          (dialog === 'new' || dialog === 'fill' || selected !== undefined)
        }
        title={
          { new: t('add'), edit: t('editSeat'), delete: t('delete'), fill: t('fillTitle') }[
            dialog ?? 'new'
          ]
        }
        onClose={() => setDialog(null)}
      >
        {dialog === 'new' && area && (
          <NewSeat
            area={area}
            first={cells.find((c) => !taken(c))}
            onDone={(seat) => {
              setDialog(null);
              set({ area: area.id, seat });
            }}
          />
        )}
        {dialog === 'edit' && selected && (
          <EditSeat seat={selected} onDone={() => setDialog(null)} />
        )}
        {dialog === 'delete' && selected && (
          <DeleteSeat
            seat={selected}
            onDone={() => {
              setDialog(null);
              set({ seat: undefined });
            }}
          />
        )}
        {dialog === 'fill' && area && <Fill area={area} onDone={() => setDialog(null)} />}
      </Dialog>
    </>
  );
}

/** 칸으로 나눈 배치도. 고칠 때는 자리를 끌거나, 자리에 초점을 두고 화살표를 누른다. */
function Grid({
  seats,
  selected,
  found,
  editing,
  onSelect,
  onMove,
  isFree,
}: {
  seats: readonly Seat[];
  selected: number | undefined;
  /** 찾는 중이 아니면 null */
  found: ((seat: Seat) => boolean) | null;
  editing: boolean;
  onSelect: (seat: Seat) => void;
  onMove: (seat: Seat, cell: Cell) => void;
  isFree: (cell: Cell) => boolean;
}) {
  const { t } = useTranslation('seats');
  const grid = useRef<HTMLDivElement>(null);
  /** 끄는 중인 자리와 지금 놓일 칸 */
  const [drag, setDrag] = useState<{ id: number; cell: Cell } | null>(null);

  // 찾은 자리나 요청에서 넘어온 자리가 화면 밖이면 보이게 옮긴다.
  useEffect(() => {
    grid.current
      ?.querySelector(`[data-seat="${selected}"]`)
      ?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }, [selected]);

  const cellAt = (e: PointerEvent): Cell => {
    const { left, top, width, height } = (grid.current as HTMLDivElement).getBoundingClientRect();
    return {
      x: Math.floor(((e.clientX - left) / width) * SEAT_COLUMNS),
      y: Math.floor(((e.clientY - top) / height) * SEAT_ROWS),
    };
  };
  const step = (seat: Seat, key: string) => {
    const by = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[key];
    if (!by) return false;
    const [dx = 0, dy = 0] = by;
    // 찬 칸은 건너뛰어 그 방향의 다음 빈 칸으로 간다.
    for (let c = { x: seat.x + dx, y: seat.y + dy }; inside(c); c = { x: c.x + dx, y: c.y + dy })
      if (isFree(c)) {
        onMove(seat, c);
        break;
      }
    return true;
  };

  return (
    <div className="overflow-auto p-4">
      <div
        ref={grid}
        className="itoc-seats"
        data-editing={editing}
        role="group"
        aria-label={t('map')}
      >
        {drag && isFree(drag.cell) && (
          <span
            className="itoc-drop"
            style={{ gridColumn: drag.cell.x + 1, gridRow: drag.cell.y + 1 }}
          />
        )}
        {seats.map((s) => {
          const ip = s.devices.flatMap((d) => d.ips)[0];
          return (
            <button
              key={s.id}
              type="button"
              className="itoc-seat"
              data-seat={s.id}
              data-empty={!s.employee && s.devices.length === 0}
              data-found={found ? found(s) : undefined}
              data-dragging={drag?.id === s.id}
              aria-pressed={s.id === selected}
              aria-label={t('seatName', {
                label: s.label,
                who: s.employee?.name ?? s.devices[0]?.assetTag ?? t('vacant'),
                x: s.x + 1,
                y: s.y + 1,
              })}
              style={{ gridColumn: s.x + 1, gridRow: s.y + 1 }}
              onClick={() => onSelect(s)}
              onKeyDown={(e) => {
                if (editing && step(s, e.key)) e.preventDefault();
              }}
              onPointerDown={(e) => {
                if (!editing || e.button !== 0) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ id: s.id, cell: s });
              }}
              onPointerMove={(e) => drag?.id === s.id && setDrag({ id: s.id, cell: cellAt(e) })}
              onPointerUp={(e) => {
                if (drag?.id === s.id) onMove(s, cellAt(e));
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              <span className="label" translate="no">
                {s.label}
              </span>
              <b className="truncate" translate={s.employee || s.devices[0] ? 'no' : undefined}>
                {s.employee?.name ?? s.devices[0]?.assetTag ?? t('vacant')}
              </b>
              <span className="truncate" translate="no">
                {ip ?? s.employee?.departmentName ?? ''}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Detail({ seat, area, children }: { seat: Seat; area: string; children: React.ReactNode }) {
  const { t } = useTranslation('seats');
  const { t: te } = useTranslation('enums');
  const { employee } = seat;
  return (
    <div className="grid gap-4">
      <Facts
        items={[
          [
            t('place'),
            <span key="p" translate="no">
              {area} {seat.label}
            </span>,
          ],
          [
            t('employee'),
            employee ? (
              <span key="e" translate="no">
                <b>{employee.name}</b> ({employee.employeeNo})
              </span>
            ) : (
              t('vacant')
            ),
          ],
          [
            t('department'),
            employee?.departmentName && (
              <span key="d" translate="no">
                {employee.departmentName}
              </span>
            ),
          ],
          [
            t('devices'),
            seat.devices.length === 0
              ? t('noDevices')
              : seat.devices.map((d) => (
                  <span key={d.id} className="block">
                    {te(`assetType.${d.type}`)}{' '}
                    <Link
                      to="/assets/$id"
                      params={{ id: d.id }}
                      className="text-brand-text"
                      translate="no"
                    >
                      {d.assetTag}
                    </Link>{' '}
                    <span className="text-fg-2" translate="no">
                      {[d.model, d.hostname, ...d.ips].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                )),
          ],
        ]}
      />
      {employee && (
        <Link
          to="/tickets"
          search={{ requester: employee.id }}
          className="hn-btn sm justify-self-start"
        >
          {t('requests')}
        </Link>
      )}
      <p className="text-xs text-fg-2">{t('ledgerNote')}</p>
      {children}
    </div>
  );
}

// ── 고치기(관리자) ──

function CellFields({ cell }: { cell: Cell | undefined }) {
  const { t } = useTranslation('seats');
  return (
    <div className="hn-grid c2">
      <Field
        label={t('column')}
        name="x"
        type="number"
        min={1}
        max={SEAT_COLUMNS}
        defaultValue={cell && cell.x + 1}
        required
      />
      <Field
        label={t('row')}
        name="y"
        type="number"
        min={1}
        max={SEAT_ROWS}
        defaultValue={cell && cell.y + 1}
        required
      />
    </div>
  );
}
/** 화면은 1부터, 저장은 0부터 센다. */
const cellOf = (form: FormData) => ({
  label: String(form.get('label')),
  x: Number(form.get('x')) - 1,
  y: Number(form.get('y')) - 1,
});

function NewSeat({
  area,
  first,
  onDone,
}: {
  area: SeatArea;
  first: Cell | undefined;
  onDone: (id: number) => void;
}) {
  const { t } = useTranslation('seats');
  const create = useMutation({
    mutationFn: (values: ReturnType<typeof cellOf>) =>
      apiSend('POST', '/api/seats', { ...values, locationId: area.id }, z.object({ id: z.int() })),
    onSuccess: ({ id }) => onDone(id),
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate(cellOf(new FormData(e.currentTarget)));
      }}
    >
      <Field
        label={t('label')}
        hint={t('labelHint')}
        name="label"
        maxLength={20}
        autoComplete="off"
        required
      />
      <CellFields cell={first} />
      <FormError error={create.error} />
      <button type="submit" className="hn-btn primary" disabled={create.isPending}>
        {t('add')}
      </button>
    </form>
  );
}

function EditSeat({ seat, onDone }: { seat: Seat; onDone: () => void }) {
  const { base, stale, refresh } = usePinned(seat);
  return (
    <div className="grid gap-4">
      {stale && <StaleNotice onRefresh={refresh} />}
      <EditForm key={base.version} seat={base} onDone={onDone} />
    </div>
  );
}

function EditForm({ seat, onDone }: { seat: Seat; onDone: () => void }) {
  const { t } = useTranslation('seats');
  const { t: te } = useTranslation('enums');
  const { data: assets = [] } = useQuery(placeableAssetsQuery);
  const [employee, setEmployee] = useState<Option | null>(
    seat.employee && {
      id: seat.employee.id,
      label: seat.employee.name,
      detail: seat.employee.employeeNo,
    },
  );
  const [asset, setAsset] = useState(seat.assetId);
  const placed = seat.devices.find((d) => d.id === seat.assetId);
  const options = placed && !assets.some((a) => a.id === placed.id) ? [placed, ...assets] : assets;
  const save = useMutation({
    mutationFn: (values: object) => apiSend('PATCH', `/api/seats/${seat.id}`, values),
    onSuccess: onDone,
  });
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        save.mutate({
          ...cellOf(form),
          employeeId: employee?.id ?? null,
          assetId: asset,
          version: seat.version,
        });
      }}
    >
      <Field
        label={t('label')}
        name="label"
        defaultValue={seat.label}
        maxLength={20}
        autoComplete="off"
        required
      />
      <CellFields cell={seat} />
      <SearchSelect
        label={t('employee')}
        hint={t('employeeHint')}
        value={employee}
        onChange={setEmployee}
        queryKey={['people']}
        search={searchPeople}
      />
      <Field label={t('asset')} hint={t('assetHint')}>
        {(control) => (
          <select
            {...control}
            className="hn-input"
            value={asset ?? ''}
            onChange={(e) => setAsset(Number(e.currentTarget.value) || null)}
          >
            <option value="">{t('none', { ns: 'common' })}</option>
            {options.map((a) => (
              <option key={a.id} value={a.id}>
                {te(`assetType.${a.type}`)} {a.assetTag} {a.model}
              </option>
            ))}
          </select>
        )}
      </Field>
      <FormError error={save.error} />
      <button type="submit" className="hn-btn primary" disabled={save.isPending}>
        {t('save', { ns: 'common' })}
      </button>
    </form>
  );
}

function DeleteSeat({ seat, onDone }: { seat: Seat; onDone: () => void }) {
  const { t } = useTranslation('seats');
  const { base, stale, refresh } = usePinned(seat);
  const remove = useMutation({
    mutationFn: () => apiSend('POST', `/api/seats/${base.id}/delete`, { version: base.version }),
    onSuccess: onDone,
  });
  return (
    <div className="grid gap-4">
      <p>{t('deleteConfirm', { label: base.label })}</p>
      <FormError error={remove.error} />
      {stale && !remove.isPending && (
        <StaleNotice action={t('stale.continue', { ns: 'common' })} onRefresh={refresh}>
          <span translate="no">
            {seat.label} {seat.employee?.name}
          </span>
        </StaleNotice>
      )}
      <button
        type="button"
        className="hn-btn danger justify-self-start"
        disabled={remove.isPending}
        onClick={() => remove.mutate()}
      >
        {t('delete')}
      </button>
    </div>
  );
}

function Fill({ area, onDone }: { area: SeatArea; onDone: () => void }) {
  const { t } = useTranslation('seats');
  const fill = useMutation({
    mutationFn: () =>
      apiSend('POST', '/api/seats/fill', { locationId: area.id }, z.object({ seated: z.int() })),
    onSuccess: onDone,
  });
  return (
    <div className="grid gap-4">
      <p>{t('fillConfirm', { count: area.unseated })}</p>
      <FormError error={fill.error} />
      <button
        type="button"
        className="hn-btn primary justify-self-start"
        disabled={fill.isPending}
        onClick={() => fill.mutate()}
      >
        {t('fill', { count: area.unseated })}
      </button>
    </div>
  );
}
