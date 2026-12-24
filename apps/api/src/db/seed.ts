import type {
  IdentityMethod,
  TicketKind,
  TicketPriority,
  TicketStatus,
  UserRole,
} from '@itoc/shared';
import { count, sql } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { requireEnv } from '../env.ts';
import { hashPassword } from '../lib/password.ts';
import { createDb } from './client.ts';
import { assertResettable } from './guard.ts';
import * as s from './schema.ts';
import * as data from './seed-data.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KST = 9 * HOUR; // 한국은 서머타임이 없어 고정값으로 충분하다.
const OPEN = 9 * HOUR;
const CLOSE = 18 * HOUR;
const HISTORY_DAYS = 90;
const REQUEST_COUNT = 1200;
const INTERNAL_COUNT = 150;

type Row<T extends PgTable> = T['$inferInsert'];
/** 숫자는 IT팀 계정 id */
type SeedActor = number | 'REQUESTER' | 'SYSTEM';

export interface SeedInput {
  seed: number;
  now: Date;
  passwordHash: string;
  categories: readonly { id: number; code: string; defaultPriority: TicketPriority }[];
  slaMinutes: Record<TicketPriority, number>;
}

/** mulberry32: 같은 시드면 항상 같은 순서의 난수를 낸다. */
function createRandom(seed: number) {
  let state = seed;
  const next = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const int = (min: number, max: number) => min + Math.floor(next() * (max - min + 1));
  return {
    int,
    chance: (probability: number) => next() < probability,
    pick: <T>(items: readonly T[]): T => items[int(0, items.length - 1)] as T,
    weighted: <T>(items: readonly (readonly [T, number])[]): T => {
      let left = next() * items.reduce((sum, [, weight]) => sum + weight, 0);
      for (const [item, weight] of items) {
        left -= weight;
        if (left < 0) return item;
      }
      return (items.at(-1) as readonly [T, number])[0];
    },
  };
}

const kstDayStart = (ms: number) => Math.floor((ms + KST) / DAY) * DAY - KST;
const isWeekend = (ms: number) => [0, 6].includes(new Date(ms + KST).getUTCDay());
const kstDate = (ms: number) => new Date(ms + KST).toISOString().slice(0, 10);
const pad = (n: number, width: number) => String(n).padStart(width, '0');

/** 근무시간(평일 9~18시) 안이면 그대로, 아니면 다음 근무 시작 시각 */
function toBusinessTime(ms: number): number {
  let day = kstDayStart(ms);
  if (!isWeekend(day)) {
    if (ms < day + OPEN) return day + OPEN;
    if (ms < day + CLOSE) return ms;
  }
  do day += DAY;
  while (isWeekend(day));
  return day + OPEN;
}

/** 담당자 한 명의 일정. 작업 시간이 서로 겹치지 않도록 빈 시간을 찾아 예약한다. */
function createAgenda() {
  const booked: { start: number; end: number }[] = [];
  return (ready: number, minutes: number) => {
    const length = minutes * MINUTE;
    let start = toBusinessTime(ready);
    for (;;) {
      if (start + length > kstDayStart(start) + CLOSE) {
        start = toBusinessTime(kstDayStart(start) + CLOSE);
        continue;
      }
      const from = start;
      const clash = booked.find((b) => b.start < from + length && b.end > from);
      if (!clash) break;
      start = toBusinessTime(clash.end);
    }
    const slot = { start, end: start + length };
    booked.push(slot);
    return slot;
  };
}

export function generateSeed({ seed, now, passwordHash, categories, slaMinutes }: SeedInput) {
  const rng = createRandom(seed);
  const nowMs = now.getTime();
  const today = kstDayStart(nowMs);
  const at = (ms: number) => new Date(ms);

  // ── 조직 ──
  const departments: Row<typeof s.departments>[] = data.DEPARTMENTS.map(({ code, name }, i) => ({
    id: i + 1,
    code,
    name,
  }));
  const locations: Row<typeof s.locations>[] = [
    ...data.DEPARTMENTS.map(({ name, floor }) => ({ building: '본관', floor, room: name })),
    { building: '본관', floor: '1층', room: '서버실' },
    { building: '본관', floor: '1층', room: '장비 창고' },
  ].map((row, i) => ({ id: i + 1, ...row }));
  const serverRoomId = data.DEPARTMENTS.length + 1;
  const storageId = data.DEPARTMENTS.length + 2;
  const itDepartmentId = data.DEPARTMENTS.length;

  // 직원 대장에는 IT팀도 있지만, 로그인 계정(users)은 IT팀만 갖는다.
  const employees: (Row<typeof s.employees> & { id: number })[] = [];
  const addEmployee = (
    employeeNo: string,
    departmentId: number,
    name = rng.pick(data.SURNAMES) + rng.pick(data.GIVEN_NAMES),
  ) => {
    const id = employees.length + 1;
    employees.push({
      id,
      employeeNo,
      name,
      phone: `내선 ${2000 + id}`,
      departmentId,
      locationId: departmentId,
    });
    return id;
  };
  const users: (Row<typeof s.users> & { id: number })[] = [];
  const addUser = (loginId: string, role: UserRole, name: string) => {
    const id = users.length + 1;
    const employeeId = addEmployee(`IT${pad(id, 3)}`, itDepartmentId, name);
    users.push({
      id,
      loginId,
      name,
      role,
      employeeId,
      passwordHash,
      mustChangePassword: loginId === 'agent04', // 최초 비밀번호 변경을 시연하는 계정
    });
    return id;
  };
  const agentIds = ['A', 'B', 'C', 'D'].map((letter, i) =>
    addUser(`agent0${i + 1}`, 'AGENT', `담당자 ${letter}`),
  );
  const leadId = addUser('lead', 'LEAD', '이팀장');
  const adminId = addUser('admin', 'ADMIN', '김관리');
  const employeeIdOf = (userId: number | undefined) => users[(userId ?? 0) - 1]?.employeeId;
  const employeeIds: number[] = [];
  data.DEPARTMENTS.forEach(({ headcount }, i) => {
    for (let n = 0; n < headcount; n += 1) {
      employeeIds.push(addEmployee(`E${pad(employeeIds.length + 1, 3)}`, i + 1));
    }
  });

  // ── 자산과 지급 이력 ──
  const assets: (Row<typeof s.assets> & { id: number })[] = [];
  const assetAssignments: Row<typeof s.assetAssignments>[] = [];
  const networkDeviceDetails: Row<typeof s.networkDeviceDetails>[] = [];
  const tagCounters = new Map<string, number>();
  const addAsset = (
    prefix: string,
    acquired: number,
    values: Omit<Row<typeof s.assets>, 'id' | 'assetTag'>,
  ) => {
    const year = kstDate(acquired).slice(0, 4);
    const no = (tagCounters.get(prefix + year) ?? 0) + 1;
    tagCounters.set(prefix + year, no);
    const asset = {
      id: assets.length + 1,
      assetTag: `${prefix}-${year}-${pad(no, 4)}`,
      serialNo: `SN${rng.int(10 ** 8, 10 ** 9 - 1)}${pad(assets.length, 4)}`,
      hostname: `${prefix.toLowerCase()}-${year.slice(2)}-${pad(no, 4)}`,
      acquiredOn: kstDate(acquired),
      warrantyUntil: kstDate(acquired + 3 * 365 * DAY),
      createdAt: at(acquired),
      updatedAt: at(acquired),
      ...values,
    };
    assets.push(asset);
    return asset;
  };
  const addAssignment = (assetId: number, employeeId: number, from: number, until?: number) => {
    const employee = employees[employeeId - 1];
    assetAssignments.push({
      id: assetAssignments.length + 1,
      assetId,
      employeeId,
      departmentId: employee?.departmentId,
      locationId: employee?.locationId,
      assignedAt: at(from),
      returnedAt: until ? at(until) : undefined,
      assignedBy: adminId,
      returnedBy: until ? adminId : undefined,
      createdAt: at(from),
    });
  };
  const addPc = (acquired: number, values: Partial<Row<typeof s.assets>>) => {
    const type = rng.chance(0.65) ? ('LAPTOP' as const) : ('DESKTOP' as const);
    const [manufacturer, model, cpu] = rng.pick<readonly [string, string, string]>(
      data.PC_MODELS[type],
    );
    const specs = { CPU: cpu, RAM: rng.pick(['16GB', '32GB']), OS: 'Windows 11 Pro' };
    const base = { type, manufacturer, model, specs };
    return addAsset(type === 'LAPTOP' ? 'NB' : 'DT', acquired, { ...base, ...values });
  };

  /** 직원 → 현재 쓰는 PC */
  const pcByEmployee = new Map<number, { id: number; since: number }>();
  for (const employee of employees) {
    const since = toBusinessTime(today - rng.int(120, 800) * DAY + rng.int(0, 8) * HOUR);
    const reused = rng.chance(0.12);
    const acquired = since - (reused ? rng.int(200, 500) : rng.int(3, 30)) * DAY;
    const pc = addPc(acquired, {
      status: 'IN_USE',
      currentEmployeeId: employee.id,
      departmentId: employee.departmentId,
      locationId: employee.locationId,
      updatedAt: at(since),
    });
    if (reused) {
      addAssignment(pc.id, rng.pick(employeeIds), acquired + 2 * DAY, since - rng.int(1, 20) * DAY);
    }
    addAssignment(pc.id, employee.id, since);
    pcByEmployee.set(employee.id, { id: pc.id, since });
  }
  for (const status of [
    'SPARE',
    'SPARE',
    'SPARE',
    'SPARE',
    'REPAIR',
    'REPAIR',
    'REPAIR',
    'RETIRED',
    'RETIRED',
    'LOST',
  ] as const) {
    const acquired = toBusinessTime(today - rng.int(900, 1500) * DAY);
    const returned = toBusinessTime(today - rng.int(10, 80) * DAY);
    const pc = addPc(acquired, {
      status,
      departmentId: itDepartmentId,
      locationId: storageId,
      retiredOn: status === 'RETIRED' ? kstDate(returned) : undefined,
      updatedAt: at(returned),
    });
    addAssignment(pc.id, rng.pick(employeeIds), acquired + 5 * DAY, returned);
  }
  const printerByLocation = new Map<number, number>();
  for (const group of data.DEVICES) {
    for (let i = 0; i < group.count; i += 1) {
      const onFloor = ['MONITOR', 'PRINTER', 'AP'].includes(group.type);
      const locationId = onFloor ? (i % data.DEPARTMENTS.length) + 1 : serverRoomId;
      const asset = addAsset(group.prefix, toBusinessTime(today - rng.int(200, 1400) * DAY), {
        type: group.type,
        manufacturer: group.manufacturer,
        model: group.model,
        status: 'IN_USE',
        departmentId: onFloor ? locationId : itDepartmentId,
        locationId,
      });
      if (group.type === 'PRINTER') printerByLocation.set(locationId, asset.id);
      if (group.role) {
        networkDeviceDetails.push({
          assetId: asset.id,
          role: group.role,
          firmware: `v${rng.int(7, 17)}.${rng.int(0, 9)}.${rng.int(1, 9)}`,
          rackPosition: onFloor ? undefined : `R1-U${rng.int(1, 42)}`,
          managerId: agentIds[1],
        });
      }
    }
  }

  // ── IP 대장 ──
  const vlans: Row<typeof s.vlans>[] = data.VLANS.map((row, i) => ({ id: i + 1, ...row }));
  const subnets: Row<typeof s.subnets>[] = data.SUBNETS.map((net, i) => ({
    id: i + 1,
    cidr: `${net.prefix}.0/${net.bits}`,
    name: net.name,
    vlanId: vlans.find((v) => v.vlanNo === net.vlanNo)?.id,
    gateway: `${net.prefix}.1`,
    dnsServers: ['10.10.20.10', '10.10.20.11'],
    purpose: net.purpose,
  }));
  const ipAddresses: Row<typeof s.ipAddresses>[] = [];
  const ipEvents: Row<typeof s.ipEvents>[] = [];
  const nextHost = new Map<data.SubnetKey, number>();
  const addIp = (
    key: data.SubnetKey,
    values: Omit<Row<typeof s.ipAddresses>, 'id' | 'subnetId' | 'address'>,
    createdAt: Date = at(today - 800 * DAY),
  ) => {
    const index = data.SUBNETS.findIndex((net) => net.key === key);
    const host = nextHost.get(key) ?? 1;
    nextHost.set(key, host + 1);
    const address = `${data.SUBNETS[index]?.prefix}.${host}`;
    const id = ipAddresses.length + 1;
    const row = { status: 'ASSIGNED' as const, ...values, createdAt, updatedAt: createdAt };
    ipAddresses.push({ id, subnetId: index + 1, address, ...row });
    ipEvents.push({
      id,
      ipAddressId: id,
      address,
      action: row.status === 'ASSIGNED' ? 'ASSIGN' : 'RESERVE',
      after: {
        status: row.status,
        asset: assets.find((a) => a.id === row.assetId)?.assetTag ?? null,
        hostname: row.hostname ?? null,
      },
      actorId: adminId,
      createdAt,
    });
  };
  const mac = (assetId: number, port = 0) =>
    `02:00:00:${[port, assetId >> 8, assetId & 255].map((n) => n.toString(16).padStart(2, '0')).join(':')}`;

  for (const { key } of data.SUBNETS) addIp(key, { status: 'RESERVED', purpose: 'GATEWAY' });
  nextHost.set('SERVER', 10);
  for (const asset of assets) {
    const common = { assetId: asset.id, hostname: asset.hostname, macAddress: mac(asset.id) };
    const role = networkDeviceDetails.find((d) => d.assetId === asset.id);
    if (asset.currentEmployeeId) {
      const since = pcByEmployee.get(asset.currentEmployeeId)?.since ?? today;
      const upperFloor = ['4층', '5층'].includes(
        locations[(asset.locationId ?? 1) - 1]?.floor ?? '',
      );
      addIp(
        upperFloor ? 'OFFICE_B' : 'OFFICE_A',
        { ...common, ownerEmployeeId: asset.currentEmployeeId, purpose: 'USER' },
        at(since),
      );
    } else if (asset.type === 'PRINTER') {
      addIp('PRINTER', {
        ...common,
        ownerEmployeeId: employeeIdOf(agentIds[2]),
        purpose: 'PRINTER',
      });
    } else if (asset.type === 'SERVER') {
      addIp('SERVER', { ...common, ownerEmployeeId: employeeIdOf(agentIds[2]), purpose: 'SERVER' });
      addIp('MGMT', {
        ...common,
        hostname: `${asset.hostname}-mgmt`,
        macAddress: mac(asset.id, 1),
        ownerEmployeeId: employeeIdOf(agentIds[2]),
        purpose: 'MGMT',
      });
    } else if (role) {
      addIp('MGMT', { ...common, ownerEmployeeId: employeeIdOf(agentIds[1]), purpose: 'MGMT' });
    }
  }
  nextHost.set('WIFI', 200);
  for (let i = 0; i < 30; i += 1) addIp('WIFI', { status: 'DHCP_POOL', purpose: 'DHCP' });
  for (let i = 0; i < 8; i += 1) addIp('SERVER', { status: 'RESERVED', note: '증설 예정' });
  for (let i = 0; i < 4; i += 1) addIp('OFFICE_A', { status: 'DEPRECATED', note: '회수 확인 중' });

  // ── 요청과 자체 업무 ──
  const tickets: (Row<typeof s.tickets> & {
    id: number;
    status: TicketStatus;
    reopenCount: number;
  })[] = [];
  const ticketEvents: Row<typeof s.ticketEvents>[] = [];
  const ticketComments: Row<typeof s.ticketComments>[] = [];
  const workLogs: Row<typeof s.workLogs>[] = [];
  const ticketAssets: Row<typeof s.ticketAssets>[] = [];
  const counters = new Map<string, Row<typeof s.ticketCounters>>();
  const agendas = agentIds.map(createAgenda);

  const randomMoment = () => {
    let day: number;
    do day = today - rng.int(0, HISTORY_DAYS - 1) * DAY;
    while (isWeekend(day) && !rng.chance(0.08));
    return day + rng.int(8 * 60 + 30, 18 * 60) * MINUTE;
  };
  // 오늘 아직 오지 않은 시각의 건은 버린다.
  const moments = [
    ...Array.from({ length: REQUEST_COUNT }, () => ['REQUEST' as const, randomMoment()] as const),
    ...Array.from({ length: INTERNAL_COUNT }, () => ['INTERNAL' as const, randomMoment()] as const),
  ]
    .filter(([, ms]) => ms <= nowMs)
    .sort((a, b) => a[1] - b[1]);
  // 같은 사람의 장비가 되풀이해서 고장 나는 '반복 장애' 사례
  const troubled = Array.from({ length: 6 }, () => rng.pick(employeeIds));

  for (const [kind, created] of moments) {
    addTicket(kind, created);
  }

  function addTicket(kind: TicketKind, created: number) {
    const id = tickets.length + 1;
    const year = Number(kstDate(created).slice(0, 4));
    const counter = counters.get(kind + year) ?? { year, kind, lastNo: 0 };
    counter.lastNo = (counter.lastNo ?? 0) + 1;
    counters.set(kind + year, counter);

    const isRequest = kind === 'REQUEST';
    const isTroubled = isRequest && rng.chance(0.06);
    const requesterId = isRequest ? rng.pick(isTroubled ? troubled : employeeIds) : undefined;
    const code = isTroubled
      ? rng.pick(['PC', 'NETWORK'])
      : isRequest
        ? rng.weighted(
            Object.entries(data.REQUEST_SCENARIOS).map(([c, v]) => [c, v.weight] as const),
          )
        : rng.pick(Object.keys(data.INTERNAL_SCENARIOS));
    const source = (isRequest ? data.REQUEST_SCENARIOS : data.INTERNAL_SCENARIOS)[code];
    const category = categories.find((c) => c.code === code);
    if (!source || !category) throw new Error(`분류 ${code}의 기준 데이터가 없습니다.`);
    const scenario = rng.pick(source.items);
    const agent = isRequest && rng.chance(0.12) ? rng.int(0, 3) : rng.pick(source.agents);
    const agentId = agentIds[agent] as number;
    const book = agendas[agent] as ReturnType<typeof createAgenda>;
    const byPhone = isRequest && rng.chance(0.1); // 전화 접수를 담당자가 대신 등록
    const requester = requesterId ? employees[requesterId - 1] : undefined;

    const ticket = {
      id,
      ticketNo: `${isRequest ? 'REQ' : 'TSK'}-${year}-${pad(counter.lastNo, 5)}`,
      kind,
      title: scenario.title,
      description: scenario.description,
      categoryId: category.id,
      priority: category.defaultPriority,
      status: 'NEW' as TicketStatus,
      requesterId,
      requesterName: requester?.name,
      requesterDepartmentId: requester?.departmentId,
      channel: !isRequest ? undefined : byPhone ? ('PHONE' as const) : ('PORTAL' as const),
      createdBy: isRequest && !byPhone ? undefined : agentId,
      identityMethod: undefined as IdentityMethod | undefined,
      identityVerifiedBy: undefined as number | undefined,
      identityVerifiedAt: undefined as Date | undefined,
      assigneeId: undefined as number | undefined,
      isSensitive: code === 'ACCOUNT' && rng.chance(0.05),
      contactPhone: requester?.phone,
      dueAt: undefined as Date | undefined,
      scheduledFor: isRequest ? undefined : kstDate(toBusinessTime(created)),
      firstResponseAt: undefined as Date | undefined,
      resolvedAt: null as Date | null,
      closedAt: undefined as Date | undefined,
      resolutionSummary: undefined as string | undefined,
      reopenCount: 0,
      createdAt: at(created),
      updatedAt: at(created),
    };
    tickets.push(ticket);

    /** 아직 오지 않은 시각의 일은 일어나지 않은 것으로 하고 false를 돌려준다. */
    const event = (
      ms: number,
      actor: SeedActor,
      values: Omit<Row<typeof s.ticketEvents>, 'id' | 'ticketId' | 'actorId' | 'createdAt'>,
    ) => {
      if (ms > nowMs) return false;
      ticketEvents.push({
        id: ticketEvents.length + 1,
        ticketId: id,
        actorId: typeof actor === 'number' ? actor : null,
        byRequester: actor === 'REQUESTER',
        createdAt: at(ms),
        ...values,
      });
      ticket.updatedAt = at(ms);
      return true;
    };
    const move = (ms: number, actor: SeedActor, to: TicketStatus, reason?: string) => {
      const type = ticket.status === 'RESOLVED' && to === 'IN_PROGRESS' ? 'REOPEN' : 'STATUS';
      if (!event(ms, actor, { type, fromValue: ticket.status, toValue: to, reason })) return false;
      ticket.status = to;
      if (to === 'RESOLVED') {
        ticket.resolvedAt = at(ms);
        ticket.resolutionSummary = scenario.resolution;
      }
      if (to === 'CLOSED') ticket.closedAt = at(ms);
      if (type === 'REOPEN') {
        ticket.resolvedAt = null;
        ticket.reopenCount += 1;
      }
      return true;
    };
    const comment = (ms: number, author: SeedActor, body: string, isInternal = false) => {
      if (ms > nowMs) return;
      ticketComments.push({
        id: ticketComments.length + 1,
        ticketId: id,
        authorId: typeof author === 'number' ? author : null,
        body,
        isInternal,
        createdAt: at(ms),
      });
    };
    const work = (slot: { start: number; end: number }) => {
      if (slot.end > nowMs) return;
      workLogs.push({
        id: workLogs.length + 1,
        ticketId: id,
        agentId,
        startedAt: at(slot.start),
        endedAt: at(slot.end),
        activity: scenario.activity,
        createdAt: at(slot.end),
      });
    };
    const session = (ready: number) => book(ready, rng.int(...scenario.minutes));
    const dueFrom = (priority: TicketPriority) => at(created + slaMinutes[priority] * MINUTE);

    ticket.dueAt = dueFrom(ticket.priority);
    event(created, ticket.createdBy ?? 'REQUESTER', { type: 'CREATED', toValue: 'NEW' });

    if (requester && code !== 'ACCOUNT' && rng.chance(0.85)) {
      const pc = pcByEmployee.get(requester.id);
      const assetId =
        code === 'PRINTER' ? printerByLocation.get(requester.locationId ?? 0) : pc?.id;
      if (assetId) {
        ticketAssets.push({
          ticketId: id,
          assetId,
          linkedBy: ticket.createdBy,
          linkedAt: at(created),
        });
      }
    }

    const recent = created > today - 14 * DAY;
    if (requesterId && created > today - 2 * DAY && rng.chance(0.3)) return; // 미배정
    if (requesterId && rng.chance(0.03)) {
      move(created + rng.int(5, 60) * MINUTE, 'REQUESTER', 'CANCELED');
      return;
    }

    // 배정
    const assigned = isRequest ? toBusinessTime(created + rng.int(3, 60) * MINUTE) : created;
    const assigner = isRequest && rng.chance(0.7) ? leadId : agentId;
    if (!event(assigned, assigner, { type: 'ASSIGNEE', toValue: String(agentId) })) return;
    ticket.assigneeId = agentId;
    ticket.firstResponseAt = at(assigned);
    if (isRequest && rng.chance(0.08)) {
      const raised = rng.pick(['P1', 'P2'] as const);
      if (raised < ticket.priority) {
        event(assigned, assigner, {
          type: 'PRIORITY',
          fromValue: ticket.priority,
          toValue: raised,
        });
        ticket.priority = raised;
        ticket.dueAt = dueFrom(raised);
      }
    }
    move(assigned, assigner, 'ASSIGNED');
    if (requesterId && rng.chance(0.4)) {
      comment(assigned + MINUTE, agentId, rng.pick(data.AGENT_COMMENTS));
      if (rng.chance(0.4)) {
        comment(assigned + rng.int(3, 30) * MINUTE, 'REQUESTER', rng.pick(data.REQUESTER_COMMENTS));
      }
    }
    if (recent && rng.chance(0.06)) return; // 착수 지연

    // 처리
    let slot = session(assigned + rng.int(5, 120) * MINUTE);
    if (code === 'ACCOUNT') {
      const method = rng.pick(['CALLBACK', 'CALLBACK', 'IN_PERSON'] as const);
      if (!event(slot.start, agentId, { type: 'IDENTITY', toValue: method })) return;
      ticket.identityMethod = method;
      ticket.identityVerifiedBy = agentId;
      ticket.identityVerifiedAt = at(slot.start);
    }
    if (!move(slot.start, agentId, 'IN_PROGRESS')) return;
    work(slot);
    if (rng.chance(0.15)) comment(slot.end, agentId, rng.pick(data.INTERNAL_NOTES), true);
    if (recent && rng.chance(0.05)) return; // 처리 지연
    if (rng.chance(0.08)) {
      if (!move(slot.end, agentId, 'ON_HOLD', rng.pick(data.HOLD_REASONS))) return;
      if (recent && rng.chance(0.5)) return; // 장기 보류
      slot = session(slot.end + rng.int(1, 3) * DAY);
      if (!move(slot.start, agentId, 'IN_PROGRESS')) return;
      work(slot);
    }
    if (!move(slot.end, agentId, 'RESOLVED')) return;

    if (requesterId && rng.chance(0.06)) {
      const reopened = slot.end + rng.int(1, 20) * HOUR;
      if (!move(reopened, 'REQUESTER', 'IN_PROGRESS', rng.pick(data.REOPEN_REASONS))) return;
      slot = session(reopened + rng.int(10, 120) * MINUTE);
      work(slot);
      if (!move(slot.end, agentId, 'RESOLVED')) return;
    }
    if (!requesterId) move(slot.end + rng.int(1, 30) * MINUTE, agentId, 'CLOSED');
    else if (rng.chance(0.75)) move(slot.end + rng.int(10, 2880) * MINUTE, 'REQUESTER', 'CLOSED');
    else move(slot.end + 7 * DAY, 'SYSTEM', 'CLOSED');
  }

  // ── 자리 배치도 ── 책상 세 개마다 통로를 둔다. 프린터는 구역의 오른쪽 끝에 놓는다.
  const seats: Row<typeof s.seats>[] = [];
  const DESKS = [0, 1, 2, 4, 5, 6, 8, 9, 10];
  const seatedAt = new Map<number, number>();
  const label = (x: number, y: number) => `${String.fromCharCode(65 + y)}-${x + 1}`;
  for (const { id: employeeId, locationId } of employees) {
    if (!locationId) continue;
    const n = seatedAt.get(locationId) ?? 0;
    seatedAt.set(locationId, n + 1);
    const x = DESKS[n % DESKS.length] ?? 0;
    const y = Math.floor(n / DESKS.length);
    seats.push({ id: seats.length + 1, locationId, label: label(x, y), x, y, employeeId });
  }
  for (const [locationId, assetId] of printerByLocation)
    seats.push({ id: seats.length + 1, locationId, label: label(11, 0), x: 11, y: 0, assetId });

  // ── 동료에게 묻기 ── 처리한 요청 일부에서 다른 담당자나 팀장에게 묻고 답을 받았다.
  const ticketFeedback: Row<typeof s.ticketFeedback>[] = [];
  for (const { id: ticketId, assigneeId, isSensitive, firstResponseAt, status } of tickets) {
    if (!assigneeId || !firstResponseAt || isSensitive || status === 'CANCELED') continue;
    if (!rng.chance(0.06)) continue;
    const askedTo = rng.pick([...agentIds, leadId].filter((id) => id !== assigneeId));
    const asked = firstResponseAt.getTime() + rng.int(5, 60) * MINUTE;
    const answered = asked + rng.int(10, 240) * MINUTE;
    if (asked > nowMs) continue;
    const [question, answer] = rng.pick(data.FEEDBACK);
    ticketFeedback.push({
      id: ticketFeedback.length + 1,
      ticketId,
      askedBy: assigneeId,
      askedTo,
      question,
      createdAt: at(asked),
      ...(answered <= nowMs && rng.chance(0.9) && { answer, answeredAt: at(answered) }),
    });
  }

  // 담당자는 맡은 요청의 메시지를 읽었다. 직원이 마지막으로 쓴 진행 중인 요청만 안 읽음으로 남긴다.
  const lastComment = new Map(ticketComments.map((c) => [c.ticketId, c]));
  const ticketReads: Row<typeof s.ticketReads>[] = tickets.flatMap((t) => {
    if (!t.assigneeId) return [];
    const last = lastComment.get(t.id);
    const waiting = last?.authorId === null && t.status !== 'CLOSED' && last.createdAt;
    const readAt = waiting ? at(waiting.getTime() - 1) : now;
    return [{ userId: t.assigneeId, ticketId: t.id, readAt }];
  });

  return {
    departments,
    locations,
    employees,
    users,
    assets,
    assetAssignments,
    networkDeviceDetails,
    vlans,
    subnets,
    ipAddresses,
    tickets,
    ticketCounters: [...counters.values()],
    ticketEvents,
    ticketComments,
    workLogs,
    ticketAssets,
    ipEvents,
    seats,
    ticketFeedback,
    ticketReads,
  };
}

export async function seedDatabase(
  ownerUrl: string,
  options: { seed?: number; now?: Date } & (
    | { password: string; passwordOf?: undefined }
    /** 운영 최초 설치. 계정마다 다른 비밀번호를 받고, 모두 첫 로그인에서 바꾼다. */
    | { passwordOf: (loginId: string) => string; password?: undefined }
  ),
) {
  // 운영 최초 설치(first-install.ts)만 예외다. 사용자가 있는 DB는 아래에서 항상 거부한다.
  const { password, passwordOf } = options;
  if (!passwordOf) assertResettable(ownerUrl);
  if (password !== undefined && password.length < 10)
    throw new Error('SEED_PASSWORD는 10자 이상이어야 합니다.');
  const db = createDb(ownerUrl, (err) => {
    throw err;
  });
  try {
    const [existing] = await db.select({ n: count() }).from(s.users);
    if (existing?.n) throw new Error('이미 사용자가 있는 DB입니다. pnpm db:reset을 사용하세요.');
    const targets = await db.select().from(s.slaTargets);
    const rows = generateSeed({
      seed: options.seed ?? 42,
      now: options.now ?? new Date(),
      passwordHash: password === undefined ? '' : await hashPassword(password),
      categories: await db.select().from(s.categories),
      slaMinutes: Object.fromEntries(targets.map((t) => [t.priority, t.targetMinutes])) as Record<
        TicketPriority,
        number
      >,
    });
    if (passwordOf) {
      for (const user of rows.users) {
        user.mustChangePassword = true;
        user.passwordHash = await hashPassword(passwordOf(user.loginId));
      }
    }
    await db.transaction(async (tx) => {
      await tx.update(s.appSettings).set({ dataMode: 'SAMPLE' });
      // 반환 객체의 키 순서가 외래 키를 만족하는 삽입 순서다.
      for (const [name, values] of Object.entries(rows)) {
        const table: PgTable = s[name as keyof typeof rows];
        for (let i = 0; i < values.length; i += 1000) {
          await tx.insert(table).values(values.slice(i, i + 1000));
        }
        // id를 직접 지정했으므로 시퀀스를 이어지게 맞춘다.
        if ('id' in table) {
          await tx.execute(
            sql`SELECT setval(pg_get_serial_sequence(${sql.raw(`'${tableName(name)}'`)}, 'id'), ${values.length})`,
          );
        }
      }
    });
    return Object.fromEntries(Object.entries(rows).map(([name, values]) => [name, values.length]));
  } finally {
    await db.$client.end();
  }
}

const tableName = (key: string) => key.replaceAll(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

export async function seedFromEnv() {
  const counts = await seedDatabase(requireEnv('DATABASE_OWNER_URL'), {
    password: requireEnv('SEED_PASSWORD'),
    seed: Number(process.env.SEED ?? 42),
  });
  process.stdout.write(`샘플 데이터 생성 완료 ${JSON.stringify(counts)}\n`);
}

if (import.meta.main) await seedFromEnv();
