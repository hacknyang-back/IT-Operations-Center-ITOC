import { z } from 'zod';

/** 보안 점검 판정(docs/QUALITY_GATES.md 1절). 나쁜 것부터. 분야의 판정은 세부 검사 중 가장 나쁜 것이다. */
export const VERDICTS = [
  'FAIL',
  'BLOCKED',
  'NOT_TESTED',
  'RETEST_NEEDED',
  'ACCEPTED_RISK',
  'PASS',
] as const;
export type Verdict = (typeof VERDICTS)[number];

const text = z.object({ ko: z.string().min(1), en: z.string().min(1) });
const commit = z.string().regex(/^[0-9a-f]{7}$/);
const verdict = z.enum(VERDICTS);

/** 사람이 쓰는 부분(docs/security/register.json) */
export const trustRegister = z.object({
  fixes: z.array(
    z.object({ severity: z.enum(['HIGH', 'MEDIUM', 'LOW']), text, commit, retest: verdict }),
  ),
  risks: z.array(z.object({ text, reason: text, owner: text, reviewBy: z.iso.date() })),
  notTested: z.array(z.object({ text, plan: text })),
});

/**
 * 점검 결과. 로그인 없이 내려받는 정적 파일이고 저장소도 공개이므로 IP·호스트 이름·경로를 넣지 않는다.
 * scripts/security/run-all.sh가 만들고 화면과 docs/SECURITY_AND_TRUST.md가 함께 쓴다.
 */
export const trustReport = trustRegister.extend({
  version: z.string(),
  codeCommit: commit,
  generatedAt: z.iso.datetime(),
  environment: text,
  checks: z.array(
    z.object({
      id: z.string().regex(/^\d\d$/),
      name: text,
      steps: z
        .array(
          z.object({
            key: z.string(),
            name: text,
            tool: z.string(),
            verdict,
            result: text,
            /** 마지막으로 실행한 코드와 날짜. 실행한 적이 없으면 null */
            codeCommit: commit.nullable(),
            date: z.iso.date().nullable(),
          }),
        )
        .min(1),
    }),
  ),
});
export type TrustReport = z.infer<typeof trustReport>;
export type TrustCheck = TrustReport['checks'][number];

export const worstVerdict = (verdicts: readonly Verdict[]): Verdict =>
  VERDICTS.find((v) => verdicts.includes(v)) ?? 'NOT_TESTED';
export const checkVerdict = (check: TrustCheck) => worstVerdict(check.steps.map((s) => s.verdict));
