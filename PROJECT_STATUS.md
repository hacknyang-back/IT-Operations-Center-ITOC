# 프로젝트 상태 — 2026-12-16 · 버전 0.1.0-dev

## 현재 Phase: 6 (보안·운영) — 계획 전

Phase 1.5~5의 기능 개발과 일괄 검증을 마쳤다(커밋 `1968ecb`, [VERIFICATION.md](VERIFICATION.md)). Phase 6은 `sudo`가 필요한 일이 많아 계획부터 세운다.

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
- [ ] 6. 보안·운영 (기능 6, Security & Trust, 배포)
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
| ⑨ | 재부팅 후 자동 기동, 백업 실제 복원 | NOT TESTED |
| ⑩ | 동시 10명 부하 시험 실측 | NOT TESTED |

## 다음 세션 첫 작업
Phase 6 계획을 세운다. 새 화면은 `apps/web/src/routes/_app.tsx`의 `NAV`, i18n 파일 두 개(ko·en), `scripts/ui-audit.ts`의 `ROUTES`에 함께 등록한다.

### 개발 메모
- API 앱은 `buildApp(databaseUrl)`(`apps/api/src/app.ts`)로 만들고 테스트는 `app.inject`를 쓴다. 테스트 DB는 실행마다 초기화되며 앱은 `itoc_app` 권한으로 접속한다.
- 테스트 파일은 순차로 돌며 `itoc_test`를 공유한다. IT팀 계정은 `createUser`, 직원은 `createEmployee`, 로그인은 `sessionHeaders`(`apps/api/test/helpers.ts`)로 만든다. `seed.test.ts`가 DB를 초기화하므로 다른 파일의 데이터가 남아 있다고 가정하지 말 것.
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
- Phase 6에서 실행할 `sudo` 스크립트: ZAP·ClamAV, nginx·systemd·ufw, PDF 보고서용 Chromium과 그 시스템 라이브러리
- 운영 배치(Phase 6) 전에 DB를 `itoc_dev`/`itoc`/`itoc_test`로 분리할지 결정

## 알려진 문제
- 사용자·권한 관리 화면과 감사 로그 화면의 Phase가 MASTER_PROMPT에 명시되지 않아 Phase 6(기능 6 마무리)에서 만든다. 운영용 최초 관리자 생성 스크립트도 Phase 6.
- 유형 자동 선택은 낱말로 고르는 제안이라 틀릴 수 있다. 예: "노트북이 회사 와이파이에 연결되지 않아요"는 네트워크가 아니라 PC·노트북으로 고른다. 직원과 담당자가 바꿀 수 있다.
- 계정 잠금은 아이디 기준이라, 남의 아이디로 일부러 5회 틀려 10분간 잠글 수 있다. 감사 로그(`ACCOUNT_LOCK`)로 추적한다.
- 개발과 운영이 같은 VM·같은 DB 이름(`itoc`)을 쓰도록 설계되어 있다. `db:reset`은 `/opt/itoc/current`가 있으면 거부하지만, Phase 6 배포 전에 운영 DB를 분리할지 결정해야 한다(`itoc_dev`/`itoc`/`itoc_test` 권장, 미확정).
- `pnpm install` 때 `@tanstack/*  skills` 승인 안내가 나온다. 에이전트용 부가 기능이라 승인하지 않았고 동작에 영향 없다.
