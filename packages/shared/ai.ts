import { z } from 'zod';
import { flag, id, line, listOf, optionalLine, paging, timestamp, version } from './common.ts';

/**
 * AI 보안. 막는 일은 PC가 하고 ITOC는 승인 목록을 주고 기록을 받아 보여 준다.
 * PC에서 온 값은 모두 믿지 않는 입력이다. 정해진 낱말과 짧은 이름만 받고, 판정은 서버가 다시 한다.
 */

export const AI_VERDICTS = ['OK', 'CAUTION', 'DANGER', 'UNKNOWN'] as const;
export type AiVerdict = (typeof AI_VERDICTS)[number];

export const AI_PLATFORMS = ['WINDOWS', 'LINUX'] as const;
export type AiPlatform = (typeof AI_PLATFORMS)[number];

/** 점검 프로그램이 보는 것. 하나라도 빠진 결과는 정상이 될 수 없다. */
export const AI_CHECK_ITEMS = ['SKILLS', 'PERMISSIONS', 'HOOKS', 'MCP', 'SECRETS'] as const;
export type AiCheckItem = (typeof AI_CHECK_ITEMS)[number];

/** 까닭마다 판정이 정해져 있다. PC가 "정상"이라고 적어 보내도 까닭이 있으면 그 판정을 따른다. */
export const AI_REASONS = {
  /** 인터넷에서 받은 것을 곧바로 실행한다 */
  RUNS_DOWNLOAD: 'DANGER',
  /** 내용을 알아볼 수 없게 감춘 명령을 실행한다 */
  HIDDEN_COMMAND: 'DANGER',
  /** 비밀번호·열쇠 파일이 있는 곳을 읽으려 한다 */
  READS_SECRETS: 'DANGER',
  /** 사용자에게 알리지 말라고 AI에 시킨다. 착한 스킬에도 흔한 말투라 위험으로는 보지 않는다 */
  HIDES_FROM_USER: 'CAUTION',
  /** 스스로 실행되는 파일이 들어 있다 */
  HAS_SCRIPT: 'CAUTION',
  /** IT팀이 승인한 목록에 없다. 서버만 붙인다 */
  NOT_APPROVED: 'CAUTION',
  /** 확인 질문 없이 AI가 무엇이든 실행하게 되어 있다 */
  NO_CONFIRMATION: 'CAUTION',
  /** 모든 명령을 미리 허락해 두었다 */
  ALLOWS_ALL_COMMANDS: 'CAUTION',
  /** 훅(자동 실행)을 모두 꺼 두었다. 문지기도 함께 꺼진다 */
  HOOKS_OFF: 'CAUTION',
  /** AI가 움직일 때 저절로 실행되는 명령이 있다 */
  HOOK_PRESENT: 'CAUTION',
  /** 회사 밖 서버와 이어져 있다 */
  REMOTE_CONNECTION: 'CAUTION',
  /** 이 PC에서 실행되는 연결 프로그램이 있다 */
  LOCAL_CONNECTION: 'CAUTION',
  /** 열쇠로 보이는 값이 설정 파일에 그대로 적혀 있다 */
  SECRET_IN_SETTINGS: 'CAUTION',
  /** 권한이 없어 읽지 못했다 */
  CANNOT_READ: 'UNKNOWN',
  /** 너무 크거나 많아서 다 보지 못했다 */
  TOO_LARGE: 'UNKNOWN',
  /** 형식이 깨져 있어 읽지 못했다 */
  BROKEN_FILE: 'UNKNOWN',
  /** 결과에 이 항목이 없다. 서버만 붙인다 */
  MISSING_ITEM: 'UNKNOWN',
} as const satisfies Record<string, AiVerdict>;
export type AiReason = keyof typeof AI_REASONS;
export const AI_REASON_CODES = Object.keys(AI_REASONS) as [AiReason, ...AiReason[]];

const RANK: Record<AiVerdict, number> = { OK: 0, CAUTION: 1, UNKNOWN: 2, DANGER: 3 };
/**
 * 가장 나쁜 판정. 확인 불가를 주의보다 위에 둔다. 다 보지 못한 결과가 "주의"로 보이면
 * 나머지는 모두 확인한 것처럼 읽힌다.
 */
export const worstAiVerdict = (verdicts: readonly AiVerdict[]): AiVerdict =>
  verdicts.reduce<AiVerdict>((worst, v) => (RANK[v] > RANK[worst] ? v : worst), 'OK');

export const verdictOf = (reasons: readonly AiReason[]): AiVerdict =>
  worstAiVerdict(reasons.map((r) => AI_REASONS[r]));

/** 파일 묶음(폴더 하나)의 SHA-256 */
export const bundleHash = z.string().regex(/^[0-9a-f]{64}$/);
/** 스킬 폴더 이름. 화면과 요청 제목에 그대로 나오므로 글자를 정해 둔다. 다른 글자는 PC가 _로 바꿔 보낸다. */
export const skillName = z.string().regex(/^[A-Za-z0-9가-힣._-]{1,64}$/);
export const pcName = z.string().regex(/^[A-Za-z0-9가-힣._-]{1,63}$/);

export const MAX_SKILLS = 200;
/** 결과 하나의 크기. 스킬 200개가 넉넉히 들어간다. */
export const CHECK_BODY_LIMIT = 64 * 1024;
export const CHECK_CODE_MINUTES = 15;
/** 이보다 오래된 결과는 정상으로 세지 않는다. */
export const CHECK_FRESH_DAYS = 30;

const reasons = z.array(z.enum(AI_REASON_CODES)).max(AI_REASON_CODES.length);

export const checkCode = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{4}(-[0-9A-HJKMNP-TV-Z]{4}){3}$/);

/** 점검 프로그램이 보내는 것 전부. 파일 내용, 경로, 계정 이름, 비밀 값이 들어갈 칸은 없다. */
export const checkSubmission = z.strictObject({
  code: checkCode,
  programVersion: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
  platform: z.enum(AI_PLATFORMS),
  pcName,
  items: z
    .array(
      z.strictObject({
        item: z.enum(AI_CHECK_ITEMS),
        reasons,
        /** 이 항목에서 본 것의 수(스킬 수, 연결 수 등) */
        count: z.int().min(0).max(100_000),
      }),
    )
    .max(AI_CHECK_ITEMS.length),
  skills: z
    .array(
      z.strictObject({
        name: skillName,
        /** 다 읽지 못한 스킬은 해시가 없다. 승인된 것으로 볼 수 없다. */
        hash: bundleHash.nullable(),
        reasons,
      }),
    )
    .max(MAX_SKILLS),
});
export type CheckSubmission = z.infer<typeof checkSubmission>;

export const checkedItem = z.object({
  item: z.enum(AI_CHECK_ITEMS),
  verdict: z.enum(AI_VERDICTS),
  reasons: z.array(z.enum(AI_REASON_CODES)),
  count: z.int(),
});
export type CheckedItem = z.infer<typeof checkedItem>;
export const checkedSkill = z.object({
  name: z.string(),
  hash: z.string().nullable(),
  verdict: z.enum(AI_VERDICTS),
  reasons: z.array(z.enum(AI_REASON_CODES)),
});
export type CheckedSkill = z.infer<typeof checkedSkill>;

/** 서버가 다시 매긴 결과. approved는 승인 목록에 있는 해시다. */
export function judge(
  input: Pick<CheckSubmission, 'items' | 'skills'>,
  approved: ReadonlySet<string>,
): { verdict: AiVerdict; items: CheckedItem[]; skills: CheckedSkill[] } {
  const skills = input.skills.map(({ name, hash, reasons: sent }) => {
    // 승인은 담당자가 내용을 본 뒤 그 해시에 준 것이다. 해시가 같으면 실행 파일이 있다는 주의는 이미 확인했다.
    // 위험한 까닭은 승인됐더라도 남긴다. 승인한 뒤에 알게 된 위험일 수 있다.
    const isApproved = hash !== null && approved.has(hash);
    const own = sent.filter((r) => !isApproved || r !== 'HAS_SCRIPT');
    if (!isApproved) own.push('NOT_APPROVED');
    if (hash === null && verdictOf(own) !== 'UNKNOWN' && !own.includes('CANNOT_READ'))
      own.push('CANNOT_READ');
    const unique = [...new Set(own)];
    return { name, hash, reasons: unique, verdict: verdictOf(unique) };
  });
  const items = AI_CHECK_ITEMS.map((item) => {
    const sent = input.items.filter((i) => i.item === item);
    const own: AiReason[] = sent.length === 1 ? [...(sent[0]?.reasons ?? [])] : ['MISSING_ITEM'];
    if (item === 'SKILLS') {
      // 세었다는 수와 보낸 목록이 다르면 빠뜨린 것이 있다.
      if (sent[0] && sent[0].count !== skills.length) own.push('TOO_LARGE');
      own.push(...skills.flatMap((s) => s.reasons));
    }
    const unique = [...new Set(own)];
    return { item, reasons: unique, verdict: verdictOf(unique), count: sent[0]?.count ?? 0 };
  });
  return { verdict: worstAiVerdict(items.map((i) => i.verdict)), items, skills };
}

// ── 직원 화면 ──

export const checkCodeRequest = z.object({ platform: z.enum(AI_PLATFORMS) });
export const checkCodeIssued = z.object({ code: checkCode, expiresAt: timestamp });

/** 점검 프로그램이 받는 답. 화면에 그대로 찍는다. */
export const checkReceipt = z.object({
  verdict: z.enum(AI_VERDICTS),
  /** 위험일 때만. 같은 문제로 이미 열린 요청이 있으면 그 번호다. */
  ticketNo: z.string().nullable(),
  /** 이 결과로 새 요청이 생겼을 때만 */
  accessCode: z.string().nullable(),
  repeated: z.boolean(),
});
export type CheckReceipt = z.infer<typeof checkReceipt>;

/** 내려받은 화면이 코드로 결과를 기다린다. */
export const checkProgressRequest = z.object({ code: checkCode });
export const checkProgress = z.object({
  state: z.enum(['WAITING', 'EXPIRED', 'DONE']),
  result: z
    .object({
      verdict: z.enum(AI_VERDICTS),
      pcName: z.string(),
      createdAt: timestamp,
      items: z.array(checkedItem),
      skills: z.array(checkedSkill),
      ticketNo: z.string().nullable(),
    })
    .nullable(),
});
export type CheckProgress = z.infer<typeof checkProgress>;

export const aiContext = z.object({ helpPhone: z.string().nullable() });

// ── IT팀 화면 ──

/** PC 한 대의 지금 상태. 결과가 없거나 오래된 PC는 정상으로 세지 않는다. */
export const PC_STATES = ['DANGER', 'UNKNOWN', 'CAUTION', 'OK', 'STALE', 'NONE'] as const;
export type PcState = (typeof PC_STATES)[number];

export const pcListQuery = paging.extend({
  state: z.enum(PC_STATES).optional(),
  q: z.string().trim().max(100).optional(),
});
export type PcListQuery = z.infer<typeof pcListQuery>;

export const pcRow = z.object({
  assetId: z.int(),
  assetTag: z.string(),
  hostname: z.string().nullable(),
  model: z.string(),
  employeeName: z.string().nullable(),
  departmentName: z.string().nullable(),
  state: z.enum(PC_STATES),
  checkId: z.int().nullable(),
  checkedAt: timestamp.nullable(),
});
export const pcList = listOf(pcRow).extend({
  counts: z.record(z.enum(PC_STATES), z.int()),
  /** 어느 PC인지 확인하지 못한 결과의 수 */
  unlinked: z.int(),
});
export type PcList = z.infer<typeof pcList>;

export const checkListQuery = paging.extend({
  unlinked: flag.optional(),
  assetId: id.optional(),
});
export type CheckListQuery = z.infer<typeof checkListQuery>;

/** 결과를 자산과 이은 까닭 */
export const CHECK_LINKS = ['ADDRESS', 'STAFF'] as const;

export const checkRow = z.object({
  id: z.int(),
  pcName: z.string(),
  platform: z.enum(AI_PLATFORMS),
  verdict: z.enum(AI_VERDICTS),
  createdAt: timestamp,
  assetId: z.int().nullable(),
  assetTag: z.string().nullable(),
  linkedBy: z.enum(CHECK_LINKS).nullable(),
  ticketId: z.int().nullable(),
  ticketNo: z.string().nullable(),
});
export type CheckRow = z.infer<typeof checkRow>;
export const checkDetail = checkRow.extend({
  programVersion: z.string(),
  clientIp: z.string().nullable(),
  items: z.array(checkedItem),
  skills: z.array(checkedSkill),
  /** 이름이 같은 장비. 이름은 누구나 적을 수 있어 추천만 한다. */
  candidate: z.object({ id: z.int(), assetTag: z.string(), model: z.string() }).nullable(),
});
export type CheckDetail = z.infer<typeof checkDetail>;

export const linkCheckRequest = z.object({ assetId: id });

// ── 문지기: PC 등록, 승인 목록, 막은 기록 ──

/** 문지기가 막은 까닭. 실제로 막았을 때만 기록이 온다. */
export const BLOCK_REASONS = [
  'SKILL_NOT_APPROVED',
  'SKILL_CHANGED',
  'SKILL_NOT_FOUND',
  'SKILL_UNREADABLE',
  'BULK_DELETE',
  'RUNS_DOWNLOAD',
  'HIDDEN_COMMAND',
  'READS_SECRETS',
  'GUARD_TAMPER',
  'NO_LIST',
] as const;
export type BlockReason = (typeof BLOCK_REASONS)[number];
/** 무엇을 하려다 막혔는지 */
export const BLOCK_TOOLS = ['SKILL', 'BASH', 'POWERSHELL', 'MONITOR'] as const;

export const SKILL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'REVOKED'] as const;
export type SkillStatus = (typeof SKILL_STATUSES)[number];
/** 담당자가 내리는 결정. 거절한 것도 다시 보고 승인할 수 있고, 승인은 언제든 거둔다. */
export const SKILL_DECISIONS = {
  PENDING: ['APPROVED', 'REJECTED'],
  APPROVED: ['REVOKED'],
  REJECTED: ['APPROVED'],
  REVOKED: ['APPROVED'],
} as const satisfies Record<SkillStatus, readonly SkillStatus[]>;

/** PC가 받는 승인 목록 */
export const approvedList = z.object({
  issuedAt: timestamp,
  skills: z.array(z.object({ name: z.string(), hash: z.string() })),
});

/** 명령 내용은 받지 않는다. 명령줄에 비밀번호가 들어 있을 수 있다. */
export const blockReport = z.strictObject({
  guardVersion: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
  blocks: z
    .array(
      z.strictObject({
        /** PC가 만든 번호. 같은 기록을 다시 보내도 한 번만 남는다. */
        uid: z.uuid(),
        reason: z.enum(BLOCK_REASONS),
        tool: z.enum(BLOCK_TOOLS),
        skillName: skillName.nullable(),
        skillHash: bundleHash.nullable(),
        occurredAt: timestamp,
      }),
    )
    .min(1)
    .max(50),
});
export type BlockReport = z.infer<typeof blockReport>;

export const skillRequest = z.strictObject({
  name: skillName,
  hash: bundleHash,
  fileCount: z.int().min(1).max(2000),
  /** 점검에서 찾은 까닭 */
  reasons,
  note: optionalLine(200),
});
export type SkillRequest = z.infer<typeof skillRequest>;
export const skillRequested = z.object({ status: z.enum(SKILL_STATUSES) });

export const createDeviceRequest = z.object({
  name: line(60),
  platform: z.enum(AI_PLATFORMS),
  assetId: id.nullish(),
});
/** 토큰은 이때 한 번만 보여 준다. */
export const deviceCreated = z.object({ id: z.int(), token: z.string() });
export const deviceRow = z.object({
  id: z.int(),
  name: z.string(),
  platform: z.enum(AI_PLATFORMS),
  assetTag: z.string().nullable(),
  guardVersion: z.string().nullable(),
  lastSeenAt: timestamp.nullable(),
  revokedAt: timestamp.nullable(),
  createdAt: timestamp,
  blockCount: z.int(),
});
export type DeviceRow = z.infer<typeof deviceRow>;

export const skillListQuery = paging.extend({ status: z.enum(SKILL_STATUSES).optional() });
export type SkillListQuery = z.infer<typeof skillListQuery>;
export const skillRow = z.object({
  id: z.int(),
  name: z.string(),
  hash: z.string(),
  status: z.enum(SKILL_STATUSES),
  fileCount: z.int(),
  reasons: z.array(z.enum(AI_REASON_CODES)),
  note: z.string().nullable(),
  deviceName: z.string().nullable(),
  decidedBy: z.string().nullable(),
  decidedAt: timestamp.nullable(),
  /** 결정한 까닭. 작업방에서 무엇을 봤는지 적는다. */
  decisionNote: z.string().nullable(),
  createdAt: timestamp,
  version,
});
export type SkillRow = z.infer<typeof skillRow>;
export const skillList = listOf(skillRow).extend({
  counts: z.record(z.enum(SKILL_STATUSES), z.int()),
});
export const decideSkillRequest = z.object({
  version,
  status: z.enum(['APPROVED', 'REJECTED', 'REVOKED']),
  note: line(300),
});

export const blockListQuery = paging.extend({
  reason: z.enum(BLOCK_REASONS).optional(),
  deviceId: id.optional(),
});
export type BlockListQuery = z.infer<typeof blockListQuery>;
export const blockRow = z.object({
  id: z.int(),
  deviceName: z.string(),
  reason: z.enum(BLOCK_REASONS),
  tool: z.enum(BLOCK_TOOLS),
  skillName: z.string().nullable(),
  skillHash: z.string().nullable(),
  occurredAt: timestamp,
  receivedAt: timestamp,
});
export type BlockRow = z.infer<typeof blockRow>;
