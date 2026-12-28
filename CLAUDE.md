# HackNyang ITOC · Atlas (IT Operations Center)

사내 IT 요청·업무·자산·IP 통합 운영 시스템. IT팀(담당자 4명 + 팀장 + 관리자)만 로그인하고, 직원 200명은 계정 없이 접수·조회한다. 동시 약 10명.
Ubuntu 22.04 VM 한 대(`guru`, `~/itoc`)가 개발 서버이자 운영 서버. Windows 브라우저로 HTTPS 접속.
원격 저장소: `origin` = https://github.com/hacknyang-back/IT-Operations-Center-ITOC (main)

## 세션 시작 시 항상
1. `PROJECT_STATUS.md`를 읽고 현재 Phase와 다음 작업을 확인한다.
2. 기준 문서: 요구사항 `docs/MASTER_PROMPT.md` · 스택·스키마·권한·지표 `docs/DESIGN.md` · 검증·보안·감사·릴리스 `docs/QUALITY_GATES.md` · 브랜드·디자인 시스템 `docs/BRAND.md`
3. Phase 1.5~5는 승인된 계획 하나로 멈추지 않고 이어서 진행한다(아래 "Phase 종료 시"). Phase 6부터는 새 계획을 세운다.

## 고정된 기술 결정 (변경 시 DESIGN.md·DECISIONS.md 먼저 수정)
- Node 26 LTS, pnpm workspaces: `apps/api`(Fastify 5 + Zod), `apps/web`(React 19 + Vite + TanStack Router/Query), `packages/shared`(enum·Zod·상태전이표·권한매트릭스), `packages/hacknyang-shared-foundation`(공통 디자인 원본 그대로, 수정 금지), `packages/hacknyang-design-system`(서버 PDF 글꼴용으로만 남김, 수정 금지)
- UI: HackNyang Shared Foundation 1.3.0의 공통 틀·`.hn-*` 클래스 + Tailwind(색·글자 크기는 `--hn-*` 토큰만 연결), 브랜드 인디고 `#5B5FEF`, 디자인 네 가지(Ember·클래식·아레나·한 화면) × 라이트·다크 8모드, 한국어/English(react-i18next), 밀도 comfortable(직원)/compact(IT)
- PostgreSQL 18 + Drizzle ORM. EXCLUDE·트리거·확장은 `db/migrations`의 커스텀 SQL
- 인증: IT팀만 DB 세션 테이블 + argon2id. 직원은 요청번호 + 확인코드(`apps/api/src/modules/intake`). 사번·접속 IP는 본인 인증이 아니다. 이메일 기능 없음. 보고서: ExcelJS, PDF는 Playwright HTML→PDF
- 테스트: Vitest(실제 PG `itoc_test`), Playwright E2E·UI 감사, k6 부하
- 운영: systemd + nginx(HTTPS) + ufw. Docker 사용 안 함
- 외부 CDN·웹폰트·외부 API 의존 금지 (사내망)

## 명령어
```bash
pnpm dev                 # api(3001) + web(5173) 동시 실행, host 0.0.0.0
pnpm lint && pnpm typecheck   # oxlint + prettier 검사, tsc (자동 정리: pnpm format)
pnpm test                # 단위 + API 통합 (itoc_test DB)
pnpm test:e2e            # Playwright 시연 시나리오 (itoc_test 초기화·시드, 빌드 결과를 운영 nginx 설정으로 https://localhost:5174)
pnpm db:generate         # schema.ts 변경분으로 마이그레이션 생성 (커스텀 SQL은 --custom --name=이름)
pnpm db:migrate          # DATABASE_OWNER_URL로 마이그레이션
pnpm db:seed             # SEED=42 고정 샘플 데이터. 비밀번호는 .env의 SEED_PASSWORD
pnpm db:reset            # 개발 DB 초기화+마이그레이션+시드 (itoc_dev·itoc_test만, itoc는 항상 거부)
pnpm build               # 타입 검사 + 웹 빌드 (API는 빌드 없이 Node가 TS를 직접 실행)
./scripts/check-env.sh   # 환경 점검
pnpm ui:audit            # 모든 라우트 × 역할 × 폭 3 × 테마 2 × 언어 2 화면 감사(20분 안팎). 일부만: pnpm ui:audit -g /reports
scripts/perf.sh 10 2m     # 동시 사용자 부하 시험(k6, 사용자 수·시간). 결과는 .data/perf/
scripts/release/build.sh    # 설치 묶음 dist/itoc-<버전>.tar.gz (커밋한 상태에서만)
scripts/release/rehearse.sh # sudo 없이 설치·업그레이드·롤백·복원 예행. deploy/를 고치면 반드시 실행
# 운영 설치·점검은 docs/OPERATIONS.md (sudo 필요 → 사용자에게 요청)
pwsh -File scripts/ai/test-guard.ps1 # Windows용 문지기의 판단만 시험(설치·전송 없음). Windows에서는 powershell -ExecutionPolicy Bypass -File
scripts/security/run-all.sh # 보안 점검 15개 분야(1시간 안팎, 커밋한 상태에서만). 일부만: run-all.sh 06 08
```
`pnpm test`, `pnpm test:e2e`, `pnpm ui:audit`, `scripts/perf.sh`는 같은 `itoc_test`를 쓰므로 동시에 실행하지 않는다. 새 라우트는 `scripts/ui-audit.ts`의 `ROUTES`에 등록한다(빠지면 감사 실패). 명령이 바뀌면 이 목록을 갱신한다.

## 코드 규칙
- TypeScript strict. `any` 금지(불가피하면 주석으로 이유).
- Node가 TS를 직접 실행하므로 상대 import에 `.ts` 확장자를 쓰고 `enum`·`namespace`·매개변수 속성은 쓰지 않는다.
- PostgreSQL 메시지는 한국어로 나온다. DB 오류는 메시지가 아니라 SQLSTATE(`err.code`)로 구분한다.
- 상태 전이·권한·지표는 각각 한 곳에만 정의: `packages/shared/ticketTransitions.ts`, `packages/shared/permissions.ts`, `apps/api/src/modules/reports/metrics.ts`.
- 권한은 서버에서 강제: 모든 라우트에 `config.access`(`public`/`requester`/`device`(문지기 PC 토큰)/`authenticated`/권한 이름) 선언 필수 + 서비스 쿼리 범위 필터. 볼 수 없는 단건 조회는 404. 직원 대장(`employees`)과 계정(`users`)을 섞지 않는다.
- 수정 API는 `version`을 받아 불일치 시 409. 수정 화면은 열 때 본 `version`을 붙들고(`usePinned`) 그 사이 바뀌면 `StaleNotice`로 알린다. "조회한 뒤 저장"하는 규칙(횟수 제한, 중복 이름)은 `lib/locks.ts`로 줄을 세운다. 오류 문구와 HTTP 상태는 `packages/shared/errors.ts` 한 곳(한/영)에만 두고 `new AppError('코드')`로 던진다. DB 제약 위반도 이 코드로 변환.
- 시간은 DB `timestamptz`, 화면은 Asia/Seoul.
- 화면 문구는 하드코딩 금지 → `apps/web/src/i18n/{ko,en}/*.json` 키(둘 다). enum·CSV 열 이름은 서버도 쓰므로 `packages/shared/labels/{ko,en}.json`. 색은 디자인 시스템 토큰만. ITOC 전용 값은 `apps/web/src/styles/`에만. 사람 이름처럼 번역하지 않는 데이터에는 `translate="no"`.
- 대시보드·보고서 수치에는 데이터 출처(지표 함수·필터·기준 시각)와 근거 목록 링크.
- 마스코트 Atlas는 로고·로그인·빈 상태·화면당 안내 1개에만. 반복 카드는 기능 아이콘, 상태는 배지. `docs/brand/`의 원본 카드는 수정 금지.
- 감사 대상 변경(사용자·권한·자산·IP·보고서 내보내기·로그인)은 `audit_logs`에 기록.

## 완료 기준 (Definition of Done)
기능 하나 = API + UI + 권한 검사 + 자동 테스트(정상·권한 거부·검증 실패) + 실제 실행 확인 + `docs/FEATURE_INVENTORY.md` 등록 + (1.5 이후) 해당 화면 UI 감사 0건.
가짜 저장, 하드코딩된 숫자, 건너뛴 테스트(`skip`)는 완료가 아니다.

## Phase 종료 시
**Phase 1.5~5 (2026-12-16 사용자 지시)**: lint·typecheck·test 통과 → `PROJECT_STATUS.md`·`CHANGELOG.md` 갱신 → 커밋·push → 바로 다음 Phase. E2E·UI 감사·보안 점검·`VERIFICATION.md`는 Phase 5 뒤에 한 번에 한다. `sudo`나 사용자 결정이 꼭 필요할 때만 멈춘다.

**그 외 Phase와 일괄 검증**
1. lint·typecheck·test·해당 E2E·(1.5 이후) UI 감사 녹색 → 2. 앱을 직접 띄워 조작 확인 → 3. `docs/FEATURE_INVENTORY.md` 갱신
4. `PROJECT_STATUS.md` · `DEV_LOG.md` · `VERIFICATION.md`(검증하지 않은 것 포함) · `CHANGELOG.md` 갱신
5. 커밋 + `git push` → 6. 5줄 이내 보고(된 것 / 확인 방법 / 검증 안 한 것 / 다음)

## Git
- 기능 단위로 자주 커밋. Conventional Commits (`feat(tickets): 재오픈 사유 필수화`).
- `.env`, 첨부·백업 파일, 인증서 키, 세션 쿠키가 든 로그는 커밋 금지. 저장소는 공개다. `.githooks/pre-commit`이 `.env`의 실제 값을 검사한다(새로 받으면 `git config core.hooksPath .githooks`). 같은 폴더의 `pre-push`는 기록이 빠진 버전 태그를 막는다.

## 멈추고 사용자에게 물을 것
- `sudo`가 필요한 일 → 직접 실행하지 말고 `deploy/` 스크립트로 만들어 실행을 요청
- 기술 스택·핵심 스키마 변경, 유료·외부 서비스, 저장소 밖 삭제, `/etc` 변경, force push, 운영 DB 데이터 삭제
- 태그 push·GitHub Release 공개
- (결정됨, 2026-12-16) DB는 `itoc_dev`(개발)/`itoc`(운영)/`itoc_test`로 분리하고 운영은 예시 데이터로 시작. 분리·설치 방법은 `docs/OPERATIONS.md`

## 정직성
- 판정은 `PASS / FAIL / ACCEPTED RISK / NOT TESTED / BLOCKED / RETEST NEEDED`만. 실행 안 한 검사는 통과로 세지 않는다.
- 모든 수치에 날짜·커밋·환경. seed 데이터로 얻은 수치는 "예시 데이터 기준"이라고 쓴다. 측정 안 한 수치를 쓰지 않는다.
- IP 중복 검사는 "대장 등록 데이터 기준"이며 실제 네트워크 탐지가 아님을 명시.
- 테스트가 실패하면 실패했다고 보고한다.

---

제품: ITOC / IT운영 업무요청 자산 IP관리 / 웹
현황: PROJECT_STATUS.md

이 제품에서는
- 태그 push와 Release는 위의 "멈추고 사용자에게 물을 것"대로 먼저 묻는다. 아래 순서는 허락을 받은 뒤의 것이다.
- 시험은 `git gate test pnpm test`로 적는다. 발행할 때는 E2E와 화면 감사까지 하고 `VERIFICATION.md`에 적는다.
- 보안 점검 15개 분야(`scripts/security/run-all.sh`)는 그대로 돌린다. `git gate review`는 사람이나 AI가 바뀐 코드를 읽은 점검이다. 하나가 다른 하나를 대신하지 않는다.

## 시작할 때

1. `git gate start`를 돌리고 나온 한 장을 읽는다. 앞서 만든 제품들이 덴 일이다. 없다고 나오면 그대로 일한다. `gate`를 모른다고 나오면 새로 받은 폴더다. 한 번만 `git -c alias.gate='!sh memory/gate.sh' gate start`로 시작한다.
2. 현황 글을 읽고 `git log -3`과 맞춰 본다. 다르면 실제가 맞다. 적힌 할 일은 참고이고, 시킨 일만 한다.

## 끝날 때

1. 현황 글을 새로 쓴다. `memory/STATUS.md`라면 30줄 안.
2. 발행한다면 보안 점검부터 한다. `git gate review`를 치면 이번에 볼 곳이 나온다(처음은 저장소 전체, 그다음은 지난 점검 뒤에 바뀐 곳). 찾은 것을 고치고, 고친 곳을 다시 본다.
   - 브랜치에서 일하면 main에 합치기 전에 `/security-review`를 써도 된다.
   - main에 바로 올렸으면 `/security-review`는 볼 것이 없어 0개로 끝난다. 위에서 나온 말로 시킨다.
3. `memory/LOG.md` 맨 위에 그 버전의 세 줄을 쓰고, 코드를 커밋한 다음 아래 둘을 돌린다. 시험 줄과 점검 줄은 이 명령만 적는다.
   - `git gate test 시험명령`
   - `git gate review 바뀐곳 3 1 /security-review` (바뀐곳이나 전체, 찾은 수, 남은 수, 무엇으로). 문서만 고친 것처럼 아주 작은 버전은 `review 건너뜀 까닭`. 안 했으면 했다고 적지 않는다.
4. 커밋하고 태그를 `git push origin v0.1.0`으로 올린 뒤 Release를 만든다. 세 줄, 시험, 점검 가운데 없는 것이 있으면 push가 막힌다. 막히면 나온 까닭대로 고치고 `git tag -d v0.1.0`으로 태그를 지운 뒤 다시 붙인다. `--no-verify`로 건너뛰거나 `gh release create`로 태그를 만들지 않는다.

## 적는 곳

- 이 저장소는 공개다. **안 고친 약점, 집과 VM의 주소, 계정**은 `memory/private/`에만 적는다. Git에 올라가지 않는다. 남은 약점은 점검 줄에 수만 적는다. 고친 약점은 숨기지 않고 LOG와 개발 기록에 적는다.
- 한 장에 나온 글을 공개 파일에 옮기지 않는다.
- 전에 정한 것은 `grep -n 낱말 memory/LOG.md`로 찾는다. 통째로 읽지 않는다.
