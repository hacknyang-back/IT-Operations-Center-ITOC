# 프로젝트 상태 — 2026-12-17 · 버전 0.1.0-dev

## 현재 Phase: 6 (보안·운영) — 진행 중

계정 관리·감사 로그 화면과 운영 배포 스크립트를 만들었고 사용자가 운영에 설치했다(재부팅 뒤 `itoc doctor` 27·0·0과 브라우저 접속은 사용자 보고). Security & Trust 화면과 보안 점검 실행기를 만들고 15개 분야를 코드 `6392710`에서 한 번에 점검했다([VERIFICATION.md](VERIFICATION.md)). 점검 중 NUL 문자 500 오류를 찾아 고쳤다. 남은 것은 관리자 권한이 필요한 두 점검(`scripts/security/root-checks.sh`)과 새 코드로의 첫 업그레이드다. 작업별 상태·결정·다음 작업은 [docs/PROGRESS.md](docs/PROGRESS.md).

## 완료 / 진행 중 / 남은 일
- [x] 0. 뼈대 — 2026-12-16
- [x] 1. 데이터·인증 — 2026-12-16
- [x] 1.5 디자인 시스템·브랜드·i18n — 2026-12-16 (UI 감사는 일괄 검증에서)
- [x] 설계 변경: 직원 간편 접수 + IT팀 전용 관리(`employees`/`users` 분리) — 2026-12-16
- [x] 2. 요청 흐름 (기능 1·2·3) — 2026-12-16 (E2E·UI 감사는 일괄 검증에서)
- [x] 3. 자산 대장 (기능 7) + 직원 대장 관리 — 2026-12-16 (E2E·UI 감사는 일괄 검증에서)
- [x] 4. IP 대장 (기능 8) — 2026-12-16 (E2E·UI 감사는 일괄 검증에서)
- [x] 5. 대시보드·보고서 (기능 4·5) — 2026-12-16 (E2E·UI 감사는 일괄 검증에서)
- [x] 일괄 검증 — E2E ①~⑧, UI 감사, 보안 점검 — 2026-12-16 (ZAP·ClamAV는 `sudo`가 필요해 BLOCKED)
- [x] 6. 보안·운영 (Security & Trust, 보안 점검, 배포) — 2026-12-17. 단, 운영 첨부 파일 악성코드 검사·백업 복원 비교(sudo)와 첫 업그레이드는 사용자 실행 대기
- [x] 직원 접수를 5개 항목(위치·부서·이름·내선·문제 내용)으로 확정 — 2026-12-17. 개발 DB까지만 적용, 운영은 업그레이드 전
- [x] HackNyang Shared Foundation 1.0.0 적용, 화면 4모드 — 2026-12-17. 개발 환경까지만, 운영은 `a63aeb3` 그대로. UI 감사는 아직 다시 하지 않음(RETEST NEEDED)
- [ ] 7. 검증·릴리스

각 Phase의 내용과 종료 조건은 `docs/MASTER_PROMPT.md` 6절, 검증 결과는 `VERIFICATION.md`.

## 시연 시나리오 ①~⑩ 상태표
| # | 시나리오 | 상태 |
|---|---|---|
| ① | 직원 요청 등록·첨부·현황·재오픈 | PASS (E2E, `1968ecb`) |
| ② | 배정·작업·투입시간·결과 기록 | PASS (E2E, `1968ecb`) |
| ③ | 자체 정기점검 → 대시보드·보고서 반영 | PASS (E2E, `1968ecb`) |
| ④ | 장비 등록·사용자/위치/상태 이력 | PASS (E2E, `1968ecb`) |
| ⑤ | 서브넷/VLAN/IP 등록·중복 차단·자산 연결 | PASS (E2E, `1968ecb`) |
| ⑥ | 요청 → 장비 → IP 관계 확인 | PASS (E2E, `1968ecb`) |
| ⑦ | 팀장 담당자별·기간별 확인, Excel/PDF | PASS (E2E, `1968ecb`) |
| ⑧ | 로그인하지 않은 직원의 관리 URL·API 접근 거부 | PASS (E2E, `1968ecb`) |
| ⑨ | 재부팅 후 자동 기동, 백업 실제 복원 | 재부팅 후 기동: PASS (사용자 보고, 직접 확인 아님). 백업 복원: NOT TESTED (예행에서만 확인) |
| ⑩ | 동시 10명 부하 시험 실측 | NOT TESTED |

## 다음 세션 첫 작업
[docs/PROGRESS.md](docs/PROGRESS.md)의 "다음 작업"부터 이어서 한다. 새 화면은 `apps/web/src/lib/nav.ts`의 `NAV`, i18n 파일 두 개(ko·en), `scripts/ui-audit.ts`의 `ROUTES`에 함께 등록한다.

### 개발 메모
- API 앱은 `buildApp(databaseUrl)`(`apps/api/src/app.ts`)로 만들고 테스트는 `app.inject`를 쓴다. 테스트 DB는 실행마다 초기화되며 앱은 `itoc_app` 권한으로 접속한다.
- 테스트 파일은 순차로 돌며 `itoc_test`를 공유한다. IT팀 계정은 `createUser`, 직원은 `createEmployee`, 로그인은 `sessionHeaders`(`apps/api/test/helpers.ts`)로 만든다. `seed.test.ts`가 DB를 초기화하므로 다른 파일의 데이터가 남아 있다고 가정하지 말 것.
- E2E와 UI 감사는 웹을 빌드해 `deploy/nginx/itoc.conf`로 띄운다(`scripts/preview-nginx.sh`). 인라인 스크립트·eval·외부 주소는 CSP에 막혀 감사가 실패한다.
- `deploy/`를 고치면 커밋 → `scripts/release/build.sh` → `scripts/release/rehearse.sh`로 확인한다. 예행에서 doctor의 실패 3건(HTTPS, CSP, 첨부 폴더 소유자)과 경고 1건(방화벽)은 root가 없어 정상이다.
- E2E도 `itoc_test`를 쓰므로 `pnpm test`와 동시에 실행하지 말 것. `pnpm dev`와는 함께 실행할 수 있다.
- 새 라우트는 `config.access`를 선언한다. 권한을 추가하면 `packages/shared/permissions.ts`와 `authz.matrix.test.ts`의 기대값을 함께 고친다.
- 감사 로그는 변경과 같은 트랜잭션에서 `writeAudit(tx, req, …)`로 남긴다.
- `ticket_events`: 담당자 변경의 값은 사용자 id 문자열, 재오픈은 `REOPEN`(RESOLVED→IN_PROGRESS)으로 기록한다(시드와 같은 규칙).
- 시연 계정: `agent01`~`agent04`, `lead`, `admin`. 비밀번호는 `.env`의 `SEED_PASSWORD`. `agent04`만 첫 로그인에서 비밀번호를 바꿔야 한다. 직원은 계정이 없고 샘플 사번은 `E001`~`E200`.
- 직원 접수는 `modules/intake`(`config.access: 'requester'`), IT팀 화면은 `modules/tickets`. 등록·전이·댓글·첨부의 실제 처리는 `tickets/service.ts`를 함께 쓰고 행위자는 `Actor = User | 'REQUESTER'`로 구분한다.
- 테이블 하나만 조회하는 drizzle select의 `sql` 하위 쿼리에서는 바깥 열이 테이블 이름 없이 출력된다(`users.id` → `id`). 하위 쿼리 대신 조인을 쓴다.
- 새 라우트는 `apps/api/src/modules/<도메인>/routes.ts`에 두고 `app.ts`에서 `/api` 접두사로 등록한다. 오류는 공통 핸들러가 `{ error: { code, message, details? } }`로 바꾼다.
- DB 제약 이름 → 오류 코드는 `lib/db-errors.ts`의 `CONSTRAINT_ERRORS` 한 곳. 변경 이력은 `lib/history.ts`의 `diff`·`changesOf`, CSV는 `lib/csv.ts`와 `modules/directory/import.ts`를 함께 쓴다.
- 지표는 `reports/metrics.ts`에만 둔다. 조건은 목록 화면의 검색 조건과 같은 값을 쓰고 `sourceListUrl`로 그 목록을 연다. `reports.test.ts`가 숫자와 목록 건수를 대조한다.
- `app_settings`는 마이그레이션이 만든 한 행만 있다. 목표시간은 여기가 아니라 `sla_targets`에 있다.

## 사람이 해야 할 일 (sudo 등)
- Windows 브라우저에서 `http://<VM-IP>:5173` 접속 확인 (`pnpm dev` 실행 중)
- 저장소는 공개로 유지하기로 결정(2026-12-16). Settings › Security에서 비공개 취약점 신고(Private vulnerability reporting)를 켜는 것을 권장
- 개발 DB 분리와 운영 설치: [docs/OPERATIONS.md](docs/OPERATIONS.md)의 "처음 설치"
- 백업을 다른 장비로 복사하는 방법 정하기(지금은 같은 VM에만 저장)

## 알려진 문제
- 유형 자동 선택은 낱말로 고르는 제안이라 틀릴 수 있다. 예: "노트북이 회사 와이파이에 연결되지 않아요"는 네트워크가 아니라 PC·노트북으로 고른다. 직원과 담당자가 바꿀 수 있다.
- 계정 잠금은 아이디 기준이라, 남의 아이디로 일부러 5회 틀려 10분간 잠글 수 있다. 감사 로그(`ACCOUNT_LOCK`)로 추적한다.
- 개발 DB 이름이 아직 `itoc`다. `deploy/split-dev-db.sh`를 실행할 때까지 `pnpm db:reset`은 거부된다.
- `pnpm install` 때 `@tanstack/*  skills` 승인 안내가 나온다. 에이전트용 부가 기능이라 승인하지 않았고 동작에 영향 없다.
