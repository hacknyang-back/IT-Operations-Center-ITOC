# IT Operations Center (itoc)

사내 IT 요청·업무·자산·IP 통합 운영 시스템. 직원 200명 / IT 담당자 4명 + 팀장 / 동시 약 10명.
Ubuntu 22.04 VM 한 대가 개발 서버이자 운영 서버. Windows 브라우저로 HTTPS 접속.

## 세션 시작 시 항상
1. `docs/PROGRESS.md`를 읽고 현재 Phase와 다음 작업을 확인한다.
2. 설계 판단이 필요하면 `docs/DESIGN.md`(스택·스키마·권한·지표 정의)를 따른다. 전체 요구사항은 `docs/MASTER_PROMPT.md`.
3. 새 Phase를 시작할 때는 Plan 모드로 계획을 먼저 세운다.

## 고정된 기술 결정 (변경 시 DESIGN.md·DECISIONS.md 먼저 수정)
- Node 26 LTS, pnpm workspaces: `apps/api`(Fastify 5 + Zod), `apps/web`(React 19 + Vite + TanStack Router/Query/Table + Tailwind + shadcn/ui), `packages/shared`(enum·Zod·상태전이표·권한매트릭스)
- PostgreSQL 18 + Drizzle ORM. EXCLUDE·트리거·확장은 `db/migrations`의 커스텀 SQL
- 인증: DB 세션 테이블 + argon2id. 보고서: ExcelJS, PDF는 Playwright HTML→PDF
- 테스트: Vitest(실제 PG `itoc_test`), Playwright E2E, k6 부하
- 운영: systemd + nginx(HTTPS) + ufw. Docker 사용 안 함
- 외부 CDN·웹폰트·외부 API 의존 금지 (사내망)

## 명령어
```bash
pnpm dev                 # api(3000) + web(5173) 동시 실행, host 0.0.0.0
pnpm lint && pnpm typecheck   # oxlint + prettier 검사, tsc (자동 정리: pnpm format)
pnpm test                # 단위 + API 통합 (itoc_test DB)
pnpm test:e2e            # Playwright 시연 시나리오 (itoc_test 초기화·시드, 포트 3100/5174)
pnpm db:generate         # schema.ts 변경분으로 마이그레이션 생성 (커스텀 SQL은 --custom --name=이름)
pnpm db:migrate          # DATABASE_OWNER_URL로 마이그레이션
pnpm db:seed             # SEED=42 고정 샘플 데이터. 비밀번호는 .env의 SEED_PASSWORD
pnpm db:reset            # 개발 DB 초기화+마이그레이션+시드 (개발 DB만)
pnpm build               # 타입 검사 + 웹 빌드 (API는 빌드 없이 Node가 TS를 직접 실행)
./scripts/check-env.sh   # 환경 점검
```
(Phase 0에서 위 스크립트를 실제로 만들고, 바뀌면 이 목록을 갱신한다.)

## 코드 규칙
- TypeScript strict. `any` 금지(불가피하면 주석으로 이유).
- Node가 TS를 직접 실행하므로 상대 import에 `.ts` 확장자를 쓰고 `enum`·`namespace`·매개변수 속성은 쓰지 않는다.
- PostgreSQL 메시지는 한국어로 나온다. DB 오류는 메시지가 아니라 SQLSTATE(`err.code`)로 구분한다.
- 상태 전이·권한·지표는 각각 한 곳에만 정의: `packages/shared/ticketTransitions.ts`, `packages/shared/permissions.ts`, `apps/api/src/modules/reports/metrics.ts`.
- 권한은 서버에서 강제: 모든 라우트에 `config.access`(`public`/`authenticated`/권한 이름) 선언 필수 + 서비스 쿼리 범위 필터. 직원의 타인 데이터 단건 조회는 404.
- 수정 API는 `version`을 받아 불일치 시 409. DB 제약 위반은 한국어 메시지로 변환.
- 시간은 DB `timestamptz`, 화면은 Asia/Seoul. UI 문구는 한국어.
- 감사 대상 변경(사용자·권한·자산·IP·보고서 내보내기·로그인)은 `audit_logs`에 기록.

## 완료 기준 (Definition of Done)
기능 하나 = API + UI + 권한 검사 + 자동 테스트(정상·권한 거부·검증 실패) + 실제 실행 확인.
가짜 저장, 하드코딩된 숫자, 건너뛴 테스트(`skip`)는 완료가 아니다.

## Phase 종료 시
1. lint·typecheck·test·해당 E2E 녹색 → 2. 앱을 직접 띄워 조작 확인 → 3. `docs/PROGRESS.md` 갱신 → 4. 커밋 → 5. 5줄 이내 보고(된 것 / 확인 방법 / 다음 할 일)

## Git
- 기능 단위로 자주 커밋. Conventional Commits (`feat(tickets): 재오픈 사유 필수화`).
- `.env`, 첨부·백업 파일, 인증서 키는 커밋 금지.

## 멈추고 사용자에게 물을 것
- `sudo`가 필요한 일 → 직접 실행하지 말고 `deploy/` 스크립트로 만들어 실행을 요청
- 기술 스택·핵심 스키마 변경, 유료·외부 서비스, 저장소 밖 삭제, `/etc` 변경, force push, 운영 DB 데이터 삭제

## 정직성
- seed 데이터와 실측값을 구분. 측정 안 한 수치를 쓰지 않는다.
- IP 중복 검사는 "대장 등록 데이터 기준"이며 실제 네트워크 탐지가 아님을 명시.
- 테스트가 실패하면 실패했다고 보고한다.
