// 점검 결과를 합치고 문서로 만드는 순수 함수. trust.test.ts가 확인한다.
import {
  type TrustCheck,
  type TrustReport,
  checkVerdict,
  VERDICTS,
} from '../../packages/shared/trust.ts';

/** 예전 코드에서 얻은 통과는 지금 코드의 통과가 아니다. 나쁜 판정은 그대로 둔다. */
export function expire(check: TrustCheck, codeCommit: string): TrustCheck {
  return {
    ...check,
    steps: check.steps.map((step) =>
      (step.verdict === 'PASS' || step.verdict === 'ACCEPTED_RISK') &&
      step.codeCommit !== codeCommit
        ? { ...step, verdict: 'RETEST_NEEDED' as const }
        : step,
    ),
  };
}

const label = (verdict: string) => verdict.replace('_', ' ');
const cell = (text: string) => text.replaceAll('|', '\\|').replaceAll('\n', ' ');
const SEVERITY = { HIGH: '높음', MEDIUM: '중간', LOW: '낮음' };

export function renderDoc(report: TrustReport): string {
  const verdicts = report.checks.map(checkVerdict);
  const counts = VERDICTS.toReversed()
    .map((v) => [v, verdicts.filter((x) => x === v).length] as const)
    .filter(([, n]) => n > 0)
    .map(([v, n]) => `${label(v)} ${n}`)
    .join(' · ');
  const when = new Date(report.generatedAt).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' });
  return `# 보안 검증 (Security & Trust)

> \`scripts/security/run-all.sh\`가 만든다. 직접 고치지 않는다. 수정 이력·남은 위험은 [security/register.json](security/register.json)을 고친 뒤 \`scripts/security/run-all.sh report\`를 실행한다.
> 화면 \`/security\`, \`/trust\`와 같은 자료(\`apps/web/public/security-trust.json\`)다. 직접 실행한 점검의 기록이며 외부 기관의 인증이 아니다.

**${counts}** — ${report.checks.length}개 분야 · ${when.slice(0, 16)} KST · 점검한 코드 \`${report.codeCommit}\` · 버전 ${report.version} · ${report.environment.ko}

판정의 뜻은 [QUALITY_GATES.md](QUALITY_GATES.md) 1절. 분야의 판정은 세부 검사 중 가장 나쁜 것이다.

## 분야별 점검

| # | 분야 | 세부 검사 | 판정 | 결과 | 도구 | 날짜 · 코드 |
|---|---|---|---|---|---|---|
${report.checks
  .flatMap((check) =>
    check.steps.map(
      (s) =>
        `| ${check.id} | ${cell(check.name.ko)} | ${cell(s.name.ko)} | ${label(s.verdict)} | ${cell(s.result.ko)} | ${cell(s.tool)} | ${s.date ? `${s.date} · \`${s.codeCommit}\`` : ''} |`,
    ),
  )
  .join('\n')}

## 수정 이력

심각도는 자체 판단이다.

| 심각도 | 내용 | 수정 커밋 | 재검증 |
|---|---|---|---|
${report.fixes.map((f) => `| ${SEVERITY[f.severity]} | ${cell(f.text.ko)} | \`${f.commit}\` | ${label(f.retest)} |`).join('\n')}

## 남은 위험 (ACCEPTED RISK)

| 위험 | 받아들인 이유 | 담당 | 재검토 기한 |
|---|---|---|---|
${report.risks.map((r) => `| ${cell(r.text.ko)} | ${cell(r.reason.ko)} | ${cell(r.owner.ko)} | ${r.reviewBy} |`).join('\n')}

## 검증하지 않은 것 (NOT TESTED)

| 항목 | 계획 |
|---|---|
${report.notTested.map((n) => `| ${cell(n.text.ko)} | ${cell(n.plan.ko)} |`).join('\n')}
`;
}
