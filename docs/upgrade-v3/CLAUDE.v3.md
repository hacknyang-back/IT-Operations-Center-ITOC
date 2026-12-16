# HackNyang ITOC · Atlas (IT Operations Center)

사내 IT 요청·업무·자산·IP 통합 운영 시스템. 직원 200명 / IT 담당자 4명 + 팀장 / 동시 약 10명.
Ubuntu 22.04 VM 한 대(`guru`, `~/itoc`)가 개발 서버이자 운영 서버. Windows 브라우저로 HTTPS 접속.
원격 저장소: `origin` = https://github.com/hacknyang-back/itoc (main)

## 세션 시작 시 항상
1. `PROJECT_STATUS.md`를 읽고 현재 Phase와 다음 작업을 확인한다.
2. 기준 문서: 요구사항 `docs/MASTER_PROMPT.md` · 스택·스키마·권한·지표 `docs/DESIGN.md` · 검증·보안·감사·릴리스 `docs/QUALITY_GATES.md` · 브랜드·디자인 시스템 `docs/BRAND.md`
3. 새 Phase는 Plan 모드로 계획부터.

## 고정된 기술 결정 (변경 시 DESIGN.md·DECISIONS.md 먼저 수정)
- Node 26 LTS, pnpm workspaces: `apps/api`(Fastify 5 + Zod), `apps/web`(React 19 + Vite + TanStack Router/Query/Table), `packages/shared`, `packages/hacknyang-design-system`(LAC 원본 그대로)
- UI: HackNyang Design System 1.0.0 토큰 → Tailwind 매핑, 브랜드 인디고 `#5B5FEF`, 라이트/다크, 한국어/English(react-i18next), 밀도 comfortable(직원)/compact(IT)
- PostgreSQL 18 + Drizzle ORM. EXCLUDE·트리거·확장은 `db/migrations`의 커스텀 SQL
- 인증: DB 세션 + argon2id. 보고서: ExcelJS, PDF는 Playwright HTML→PDF
- 테스트: Vitest(실제 PG `itoc_test`), Playwright E2E·UI 감사, k6 부하
- 운영: systemd + nginx(HTTPS) + ufw. Docker 사용 안 함
- 외부 CDN·웹폰트·외부 API 의존 금지 (사내망)

## 명령어
<!-- 업그레이드 시: 기존 CLAUDE.md의 실제 명령어 목록을 그대로 유지하고 아래는 없을 때만 추가 -->
```bash
pnpm dev | pnpm lint | pnpm typecheck | pnpm test | pnpm test:e2e
pnpm db:migrate | pnpm db:seed | pnpm db:reset (개발 DB만)
pnpm ui:audit [--routes ...]       # UI 감사 (Phase 1.5부터)
./scripts/security/run-all.sh      # 보안 점검 (Phase 6부터)
./scripts/check-env.sh
```

## 코드 규칙
- TypeScript strict, `any` 금지(불가피하면 이유 주석).
- 한 곳에만 정의: 상태 전이 `packages/shared/ticketTransitions.ts`, 권한 `packages/shared/permissions.ts`, 지표 `apps/api/src/modules/reports/metrics.ts`.
- 권한은 서버에서 강제. 직원의 타인 데이터 단건 조회는 404.
- 수정 API는 `version` 불일치 시 409. DB 제약 위반은 한/영 메시지로 변환.
- 화면 문구는 하드코딩 금지 → i18n 키(ko·en 둘 다). 색·간격은 디자인 시스템 토큰만.
- 대시보드·보고서 수치에는 데이터 출처(지표 함수·필터·기준 시각)와 근거 목록 링크.
- 감사 대상 변경(사용자·권한·자산·IP·보고서 내보내기·로그인)은 `audit_logs`에 기록.
- 마스코트 Atlas는 로고·로그인·빈 상태·화면당 안내 1개에만. 반복 카드는 기능 아이콘, 상태는 배지.

## 완료 기준 (Definition of Done)
API + UI + 권한 검사 + 자동 테스트(정상·권한 거부·검증 실패) + 실제 실행 확인 + `docs/FEATURE_INVENTORY.md` 등록 + (1.5 이후) 해당 화면 UI 감사 0건.
가짜 저장, 하드코딩 숫자, `skip`된 테스트는 완료가 아니다.

## Phase 종료 시
1. lint·typecheck·test·E2E·UI 감사 녹색 → 2. 앱 직접 조작 확인 → 3. FEATURE_INVENTORY 갱신
4. `PROJECT_STATUS.md` · `DEV_LOG.md` · `VERIFICATION.md`(검증하지 않은 것 포함) · `CHANGELOG.md` 갱신
5. 커밋 + `git push` → 6. 5줄 보고(된 것 / 확인 방법 / 검증 안 한 것 / 다음)

## 정직성
- 판정은 `PASS / FAIL / ACCEPTED RISK / NOT TESTED / BLOCKED / RETEST NEEDED`만. 실행 안 한 검사는 통과로 세지 않는다.
- 모든 수치에 날짜·커밋·환경. seed 데이터 수치는 "예시 데이터 기준". 측정 안 한 수치는 쓰지 않는다.
- IP 중복 검사는 "대장 등록 데이터 기준". 테스트가 실패하면 실패했다고 보고한다.

## Git
- 기능 단위로 자주 커밋, Conventional Commits. Phase 종료 시 push.
- `.env`, 첨부·백업, 인증서 키, 세션 쿠키가 든 로그는 커밋 금지 (Gitleaks로 확인).

## 멈추고 사용자에게 물을 것
- `sudo`가 필요한 일 → `scripts/` 또는 `deploy/`에 스크립트로 만들어 실행 요청
- 기술 스택·핵심 스키마 변경, 유료·외부 서비스, 저장소 밖 삭제, `/etc` 변경, force push, 운영 DB 데이터 삭제
- 태그 push·GitHub Release 공개
- (권장, 미확정) 운영 배치 시 DB를 `itoc_dev`/`itoc`/`itoc_test`로 분리 — 제안만
