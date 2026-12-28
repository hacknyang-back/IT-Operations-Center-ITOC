import { createHash, randomBytes } from 'node:crypto';
import {
  type AiPlatform,
  type AiReason,
  CHECK_CODE_MINUTES,
  CHECK_FRESH_DAYS,
  type CheckListQuery,
  type CheckProgress,
  type CheckReceipt,
  type CheckSubmission,
  judge,
  LABELS,
  PC_STATES,
  type PcListQuery,
} from '@itoc/shared';
import { and, count, desc, eq, gt, inArray, isNotNull, isNull, lt, or, sql } from 'drizzle-orm';
import type { FastifyRequest } from 'fastify';
import type { Db } from '../../db/client.ts';
import {
  aiCheckCodes,
  aiChecks,
  assets,
  categories,
  departments,
  employees,
  ipAddresses,
  ticketComments,
  tickets,
} from '../../db/schema.ts';
import { accessCodeFor } from '../../lib/access-code.ts';
import { writeAudit } from '../../lib/audit.ts';
import { AppError } from '../../lib/errors.ts';
import { lockKey } from '../../lib/locks.ts';
import { isOpenTicket, likePattern, visibleTickets } from '../tickets/filter.ts';
import { insertRequest, type Tx } from '../tickets/service.ts';
import { approvedHashes } from './skills.ts';

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
/** IPv4로 들어온 주소가 ::ffff:10.0.0.1 꼴로 보일 수 있다. */
const clientIp = (req: FastifyRequest) => req.ip.replace(/^::ffff:/, '');
const PCS = ['DESKTOP', 'LAPTOP'] as const;
const inUsePc = () => and(inArray(assets.type, [...PCS]), eq(assets.status, 'IN_USE'));

// ── 1회용 코드 ──

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 16자, 80비트. 15분 안에 맞혀 볼 수 없다. */
const newCode = () =>
  Array.from(randomBytes(16), (b) => ALPHABET[b % 32])
    .join('')
    .replaceAll(/(.{4})(?=.)/g, '$1-');

/**
 * 결과는 코드가 있어야만 올릴 수 있으므로, 하루에 나가는 코드 수가 곧 저장되는 결과 수의 상한이다.
 * 로그인이 없는 기능이라 주소 하나의 한도와 모두 합친 한도를 함께 둔다.
 */
const CODES_PER_ADDRESS = 100;
const CODES_PER_DAY = 1000;

export function issueCode(db: Db, req: FastifyRequest, platform: AiPlatform) {
  const code = newCode();
  const expiresAt = new Date(Date.now() + CHECK_CODE_MINUTES * 60_000);
  const day = sql`now() - interval '24 hours'`;
  return db.transaction(async (tx) => {
    await lockKey(tx, 'ai-check-codes');
    await tx.delete(aiCheckCodes).where(lt(aiCheckCodes.createdAt, day));
    const [n] = await tx
      .select({
        all: count(),
        mine: sql<number>`count(*) FILTER (WHERE ${aiCheckCodes.clientIp} = ${clientIp(req)}::inet)`.mapWith(
          Number,
        ),
      })
      .from(aiCheckCodes);
    if ((n?.mine ?? 0) >= CODES_PER_ADDRESS || (n?.all ?? 0) >= CODES_PER_DAY)
      throw new AppError('TOO_MANY_REQUESTS');
    await tx
      .insert(aiCheckCodes)
      .values({ id: sha256(code), platform, clientIp: clientIp(req), expiresAt });
    return { code, expiresAt };
  });
}

// ── 결과 접수 ──

/**
 * 어느 장비인지. 보낸 PC 이름은 누구나 적을 수 있으므로, 접속한 주소가 IP 대장에서 그 장비의 것이고
 * 이름도 어긋나지 않을 때만 잇는다. 그러지 않으면 담당자가 확인해 잇는다.
 */
async function deviceOf(tx: Tx, req: FastifyRequest, pcName: string) {
  const [device] = await tx
    .select({ id: assets.id, hostname: assets.hostname })
    .from(ipAddresses)
    .innerJoin(assets, eq(assets.id, ipAddresses.assetId))
    .where(
      and(
        sql`${ipAddresses.address} = ${clientIp(req)}::inet`,
        eq(ipAddresses.status, 'ASSIGNED'),
        inUsePc(),
      ),
    );
  if (!device) return null;
  const same = !device.hostname || device.hostname.toLowerCase() === pcName.toLowerCase();
  return same ? device.id : null;
}

/** 주소 하나에서 하루에 만들 수 있는 요청 수. 넘으면 그 주소에서 만든, 아직 열려 있는 마지막 요청에 잇는다. */
const TICKETS_PER_ADDRESS = 20;

const reasonText = (reasons: readonly AiReason[]) =>
  reasons.map((r) => LABELS.ko.aiReason[r]).join(', ');

async function reportDanger(
  tx: Tx,
  req: FastifyRequest,
  body: CheckSubmission,
  found: ReturnType<typeof judge>,
  dangerKey: string,
  assetId: number | null,
  accessCode: string,
) {
  // 같은 PC의 같은 위험으로 열려 있는 요청이 있으면 다시 만들지 않는다.
  const [open] = await tx
    .select({ id: tickets.id, ticketNo: tickets.ticketNo })
    .from(aiChecks)
    .innerJoin(tickets, eq(tickets.id, aiChecks.ticketId))
    .where(and(eq(aiChecks.dangerKey, dangerKey), isOpenTicket()))
    .orderBy(desc(tickets.id))
    .limit(1);
  if (open) return { ...open, isNew: false };

  const recent = await tx
    .selectDistinct({ id: tickets.id, ticketNo: tickets.ticketNo, isOpen: isOpenTicket() })
    .from(aiChecks)
    .innerJoin(tickets, eq(tickets.id, aiChecks.ticketId))
    .where(
      and(
        sql`${tickets.clientIp} = ${clientIp(req)}::inet`,
        gt(tickets.createdAt, sql`now() - interval '24 hours'`),
      ),
    )
    .orderBy(desc(tickets.id));
  // 취소된 요청에 이으면 진짜 위험이 묻힌다. 열린 것이 없으면 한도를 넘어도 새로 만든다.
  const last = recent.find((r) => r.isOpen);
  if (recent.length >= TICKETS_PER_ADDRESS && last) {
    await tx.insert(ticketComments).values({
      ticketId: last.id,
      authorId: null,
      // 확인코드를 가진 직원도 보는 글이라 다른 PC의 이름은 적지 않는다.
      body: '같은 주소의 다른 점검에서도 위험을 찾았습니다. 하루 요청 수가 많아 이 요청에 이었습니다. IT팀은 "AI 보안"의 점검 결과에서 확인하세요.',
      createdAt: new Date(),
    });
    return { id: last.id, ticketNo: last.ticketNo, isNew: false };
  }

  const [category] = await tx
    .select({ id: categories.id })
    .from(categories)
    .where(eq(categories.code, 'AI_SECURITY'));
  if (!category) throw new Error('AI_SECURITY 유형이 없습니다.');
  const lines = [
    `점검 프로그램이 PC "${body.pcName}"에서 위험을 찾았습니다. 결과는 PC가 보낸 것이고 본인 확인을 거치지 않았습니다.`,
    '',
    ...found.items
      .filter((i) => i.verdict === 'DANGER')
      .map((i) => `- ${LABELS.ko.aiItem[i.item]}: ${reasonText(i.reasons)}`),
    ...found.skills
      .filter((s) => s.verdict === 'DANGER')
      .slice(0, 20)
      .map((s) => `- 스킬 "${s.name}": ${reasonText(s.reasons)}`),
    '',
    '먼저 할 일: 사용자에게 전화해 인터넷을 끊었는지 확인합니다.',
  ];
  const ticket = await insertRequest(tx, 'REQUESTER', {
    title: `AI 점검에서 위험 발견: ${body.pcName}`,
    description: lines.join('\n'),
    categoryId: category.id,
    isSensitive: false,
    contactPhone: null,
    locationText: null,
    assetIds: assetId ? [assetId] : [],
    deviceId: assetId ?? undefined,
    requester: { name: 'AI 점검 프로그램' },
    channel: 'PORTAL',
    clientIp: clientIp(req),
    accessCode,
  });
  return { id: ticket.id, ticketNo: ticket.ticketNo, isNew: true };
}

export function submitCheck(
  db: Db,
  req: FastifyRequest,
  body: CheckSubmission,
  secret: string,
): Promise<CheckReceipt> {
  const { code, ...content } = body;
  const codeHash = sha256(code);
  const digest = sha256(JSON.stringify(content));
  return db.transaction(async (tx) => {
    // 같은 코드로 동시에 두 번 보내도 한 줄로 선다. 같은 위험의 요청이 이미 있는지도 여기서 정해진다.
    await lockKey(tx, 'ai-check-submit');
    const [issued] = await tx
      .select()
      .from(aiCheckCodes)
      .where(eq(aiCheckCodes.id, codeHash))
      .for('update');

    if (issued?.usedAt) {
      // 응답을 못 받아 똑같이 다시 보낸 것이면 앞서 받은 결과를 알려 준다. 내용이 다르면 거절한다.
      const [done] = await tx
        .select({ verdict: aiChecks.verdict, digest: aiChecks.digest, ticketNo: tickets.ticketNo })
        .from(aiChecks)
        .leftJoin(tickets, eq(tickets.id, aiChecks.ticketId))
        .where(eq(aiChecks.codeHash, codeHash));
      if (done?.digest !== digest) throw new AppError('CHECK_CODE_INVALID');
      return {
        verdict: done.verdict,
        ticketNo: done.ticketNo,
        accessCode: null,
        repeated: true,
      };
    }
    // 없는 코드, 지난 코드, 다른 운영체제용 코드를 구분해 알려 주지 않는다.
    if (!issued || issued.expiresAt <= new Date() || issued.platform !== body.platform)
      throw new AppError('CHECK_CODE_INVALID');

    const found = judge(body, await approvedHashes(tx));
    const assetId = await deviceOf(tx, req, body.pcName);
    let dangerKey: string | null = null;
    let ticket: { id: number; ticketNo: string; isNew: boolean } | null = null;
    const accessCode = accessCodeFor('ai-check', code, secret);
    if (found.verdict === 'DANGER') {
      const pc = assetId ? `asset:${assetId}` : `pc:${clientIp(req)}:${body.pcName.toLowerCase()}`;
      const what = [
        ...found.items.filter((i) => i.verdict === 'DANGER').map((i) => i.item),
        ...found.skills.filter((s) => s.verdict === 'DANGER').map((s) => `${s.name}=${s.hash}`),
      ];
      dangerKey = sha256(JSON.stringify([pc, what.sort()]));
      ticket = await reportDanger(tx, req, body, found, dangerKey, assetId, accessCode);
    }
    await tx.insert(aiChecks).values({
      codeHash,
      digest,
      platform: body.platform,
      programVersion: body.programVersion,
      pcName: body.pcName,
      clientIp: clientIp(req),
      ...found,
      windows: body.platform === 'WINDOWS' ? body.windows : null,
      assetId,
      linkedBy: assetId ? 'ADDRESS' : null,
      dangerKey,
      ticketId: ticket?.id,
    });
    await tx.update(aiCheckCodes).set({ usedAt: new Date() }).where(eq(aiCheckCodes.id, codeHash));
    return {
      verdict: found.verdict,
      ticketNo: ticket?.ticketNo ?? null,
      accessCode: ticket?.isNew ? accessCode : null,
      repeated: false,
    };
  });
}

/** 점검 프로그램을 받은 화면이 자기 코드로 결과를 기다린다. 코드가 없으면 아무것도 볼 수 없다. */
export async function checkProgress(db: Db, code: string): Promise<CheckProgress> {
  const id = sha256(code);
  const [done] = await db
    .select({
      verdict: aiChecks.verdict,
      pcName: aiChecks.pcName,
      createdAt: aiChecks.createdAt,
      items: aiChecks.items,
      skills: aiChecks.skills,
      windows: aiChecks.windows,
      ticketNo: tickets.ticketNo,
    })
    .from(aiChecks)
    .leftJoin(tickets, eq(tickets.id, aiChecks.ticketId))
    .where(
      // 화면을 열어 둔 PC에서 나중에 다른 사람이 보지 않도록 하루가 지나면 닫는다.
      and(eq(aiChecks.codeHash, id), gt(aiChecks.createdAt, sql`now() - interval '24 hours'`)),
    );
  if (done) return { state: 'DONE', result: done };
  const [waiting] = await db
    .select({ id: aiCheckCodes.id })
    .from(aiCheckCodes)
    .where(
      and(
        eq(aiCheckCodes.id, id),
        isNull(aiCheckCodes.usedAt),
        gt(aiCheckCodes.expiresAt, new Date()),
      ),
    );
  return { state: waiting ? 'WAITING' : 'EXPIRED', result: null };
}

// ── IT팀 화면 ──

/** 장비마다 마지막 결과. 결과가 없으면 NONE, 오래됐으면 STALE이며 둘 다 정상으로 세지 않는다. */
const latest = (db: Pick<Db, 'selectDistinctOn'>) =>
  db
    .selectDistinctOn([aiChecks.assetId], {
      assetId: aiChecks.assetId,
      checkId: sql<number>`${aiChecks.id}`.mapWith(Number).as('check_id'),
      verdict: aiChecks.verdict,
      checkedAt: sql<Date>`${aiChecks.createdAt}`.mapWith(aiChecks.createdAt).as('checked_at'),
    })
    .from(aiChecks)
    .where(isNotNull(aiChecks.assetId))
    .orderBy(aiChecks.assetId, desc(aiChecks.createdAt), desc(aiChecks.id))
    .as('latest');

export async function listPcs(
  db: Pick<Db, 'select' | 'selectDistinctOn' | '$count'>,
  query: PcListQuery,
) {
  const last = latest(db);
  const state = sql<(typeof PC_STATES)[number]>`CASE
    WHEN ${last.checkId} IS NULL THEN 'NONE'
    WHEN ${last.verdict} = 'DANGER' THEN 'DANGER'
    WHEN ${last.checkedAt} < now() - make_interval(days => ${sql.raw(String(CHECK_FRESH_DAYS))}) THEN 'STALE'
    ELSE ${last.verdict} END`;
  const pattern = query.q ? likePattern(query.q) : null;
  const base = and(
    inUsePc(),
    pattern
      ? or(
          sql`${assets.assetTag} ILIKE ${pattern}`,
          sql`${assets.hostname} ILIKE ${pattern}`,
          sql`${employees.name} ILIKE ${pattern}`,
        )
      : undefined,
  );
  const grouped = await db
    .select({ state, n: count() })
    .from(assets)
    .leftJoin(last, eq(last.assetId, assets.id))
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .where(base)
    .groupBy(sql`1`);
  const n = (s: string) => grouped.find((g) => g.state === s)?.n ?? 0;
  const counts = Object.fromEntries(PC_STATES.map((s) => [s, n(s)])) as Record<
    (typeof PC_STATES)[number],
    number
  >;
  const items = await db
    .select({
      assetId: assets.id,
      assetTag: assets.assetTag,
      hostname: assets.hostname,
      model: assets.model,
      employeeName: employees.name,
      departmentName: departments.name,
      state,
      checkId: last.checkId,
      checkedAt: last.checkedAt,
    })
    .from(assets)
    .leftJoin(last, eq(last.assetId, assets.id))
    .leftJoin(employees, eq(employees.id, assets.currentEmployeeId))
    .leftJoin(departments, eq(departments.id, assets.departmentId))
    .where(and(base, query.state ? sql`${state} = ${query.state}` : undefined))
    .orderBy(
      sql`array_position(ARRAY['DANGER','UNKNOWN','CAUTION','STALE','NONE','OK'], ${state})`,
      sql`${last.checkedAt} DESC NULLS LAST`,
      assets.assetTag,
    )
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  const [unlinked] = await db.select({ n: count() }).from(aiChecks).where(isNull(aiChecks.assetId));
  return {
    items,
    total: query.state ? counts[query.state] : PC_STATES.reduce((sum, s) => sum + counts[s], 0),
    counts,
    unlinked: unlinked?.n ?? 0,
  };
}

const checkColumns = {
  id: aiChecks.id,
  pcName: aiChecks.pcName,
  platform: aiChecks.platform,
  verdict: aiChecks.verdict,
  createdAt: aiChecks.createdAt,
  assetId: aiChecks.assetId,
  assetTag: assets.assetTag,
  linkedBy: aiChecks.linkedBy,
  ticketId: tickets.id,
  ticketNo: tickets.ticketNo,
};

type Viewer = Parameters<typeof visibleTickets>[0];
/** 볼 수 없는 요청은 번호도 싣지 않는다. 위험으로 생긴 요청이 나중에 민감으로 바뀔 수 있다. */
const seenTicket = (viewer: Viewer) =>
  and(eq(tickets.id, aiChecks.ticketId), visibleTickets(viewer));

export async function listChecks(db: Db, viewer: Viewer, query: CheckListQuery) {
  const where = and(
    query.unlinked ? isNull(aiChecks.assetId) : undefined,
    query.assetId ? eq(aiChecks.assetId, query.assetId) : undefined,
  );
  const [total] = await db.select({ n: count() }).from(aiChecks).where(where);
  const items = await db
    .select(checkColumns)
    .from(aiChecks)
    .leftJoin(assets, eq(assets.id, aiChecks.assetId))
    .leftJoin(tickets, seenTicket(viewer))
    .where(where)
    .orderBy(desc(aiChecks.id))
    .limit(query.pageSize)
    .offset((query.page - 1) * query.pageSize);
  return { items, total: total?.n ?? 0 };
}

const byName = (pcName: string) =>
  and(inUsePc(), sql`lower(${assets.hostname}) = lower(${pcName})`);

export async function getCheck(db: Db, viewer: Viewer, checkId: number) {
  const [row] = await db
    .select({
      ...checkColumns,
      programVersion: aiChecks.programVersion,
      clientIp: aiChecks.clientIp,
      items: aiChecks.items,
      skills: aiChecks.skills,
      windows: aiChecks.windows,
    })
    .from(aiChecks)
    .leftJoin(assets, eq(assets.id, aiChecks.assetId))
    .leftJoin(tickets, seenTicket(viewer))
    .where(eq(aiChecks.id, checkId));
  if (!row) throw new AppError('NOT_FOUND');
  const same = row.assetId
    ? []
    : await db
        .select({ id: assets.id, assetTag: assets.assetTag, model: assets.model })
        .from(assets)
        .where(byName(row.pcName))
        .limit(2);
  // 이름이 같은 장비가 둘이면 추천하지 않는다.
  return { ...row, candidate: same.length === 1 ? (same[0] ?? null) : null };
}

/** 담당자가 직원에게 확인하고 결과를 장비와 잇는다. */
export function linkCheck(db: Db, req: FastifyRequest, checkId: number, assetId: number) {
  return db.transaction(async (tx) => {
    const [check] = await tx
      .select({ id: aiChecks.id, pcName: aiChecks.pcName, assetId: aiChecks.assetId })
      .from(aiChecks)
      .where(eq(aiChecks.id, checkId))
      .for('update');
    if (!check) throw new AppError('NOT_FOUND');
    if (check.assetId !== null) throw new AppError('VERSION_CONFLICT');
    const [asset] = await tx
      .select({ id: assets.id, assetTag: assets.assetTag })
      .from(assets)
      .where(and(eq(assets.id, assetId), inUsePc()));
    if (!asset) throw new AppError('INVALID_REFERENCE');
    await tx
      .update(aiChecks)
      .set({ assetId: asset.id, linkedBy: 'STAFF' })
      .where(eq(aiChecks.id, check.id));
    await writeAudit(tx, req, {
      action: 'AI_CHECK_LINK',
      entityType: 'aiCheck',
      entityId: check.id,
      before: { pcName: check.pcName, assetTag: null },
      after: { pcName: check.pcName, assetTag: asset.assetTag },
    });
  });
}
