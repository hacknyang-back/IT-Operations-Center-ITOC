# 프로젝트 상태 — 2026-12-24 · 버전 1.2.0 (발행 전)

## v1.2.0 — 브랜치 `feat/convenience`, 아직 발행하지 않음

매일 쓰는 사람이 편하도록 대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰 메뉴, 디자인 네 가지를 더했다. DB에는 테이블 3개와 빈 칸이 추가되고 지우는 것은 없다. 기능 표는 [docs/CONVENIENCE.md](docs/CONVENIENCE.md), 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.2.0 기록.

- **이어서 할 일**: 아래 [v1.2.0 이어 하기](#v120-이어-하기)의 순서대로 남은 검증을 끝내고 발행한다.
- 발행한 뒤에는 운영 서버를 v1.2.0으로 바로 올린다. 방법과 사람이 직접 확인할 것은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 있다(2027년 2~3월 실사용 시험 때).

### v1.2.0 이어 하기

개발은 끝났고 마지막 검증이 남았다. **모두 통과해야 발행한다.** 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.2.0 기록에 있다. 코드가 마지막으로 바뀐 커밋은 `8bde590`이고, 그 뒤로는 문서만 바뀌었다(`scripts/code-commit.sh`로 확인). 제품 코드는 `762d38b` 뒤로 그대로이고, 그 뒤에는 시험과 점검 스크립트만 고쳤다.

| 검증 | 결과 (2026-12-24) |
|---|---|
| 린트, 타입 | PASS (`8bde590`) |
| 단위·API 시험 | PASS, 318개 (`762d38b`) |
| 브라우저 시험 | PASS, 48개 (`8bde590`) |
| 10명 부하 10분 | PASS, 실패 0건 (`8bde590`) |
| 설치 예행, v1.1.1 자료로 올리기 → 되돌리기 → 다시 올리기 | PASS (`762d38b`) |
| 전체 화면 감사 | 자리 배치도 3개가 실패해 고쳤고 그 3개는 통과. **고친 뒤의 전체 감사가 남음** |
| 보안 점검 15개 분야 | **처음부터 다시 돌려야 함.** 04번(ZAP)이 메모리 부족으로 멈춰 설정을 고쳤고, 그래서 앞의 결과도 다시 확인해야 함 |

이어 하는 순서:

1. 준비. 디스크 여유가 **3,072MB보다 많아야** 한다. 적으면 제품이 첨부를 받지 않아 첨부 시험이 실패한다. 다른 무거운 일과 겹치면 동시 작업 시험이 시간 초과로 실패한다.
   ```bash
   cd ~/itoc && git fetch && git switch feat/convenience && git pull && pnpm install
   git status --short && scripts/code-commit.sh && df -BM --output=avail ~
   ```
   새 컴퓨터라면 [README의 개발 안내](README.md#빠른-설치)대로 `.env`와 시험 DB를 준비하고, `scripts/security/install-tools.sh`로 점검 도구를 넣는다. `.env`는 저장소에 없다.
2. 남은 검증. 하나씩 차례로 돌린다.
   ```bash
   pnpm lint && pnpm typecheck && pnpm test                       # 몇 분
   scripts/release/build.sh && scripts/release/rehearse.sh        # 설치 묶음. 보안 점검 03·05가 이 묶음을 본다
   scripts/security/run-all.sh                                    # 15개 분야 전부. 2~3시간
   ```
   - 보안 점검의 06번에 전체 화면 감사(`pnpm ui:audit`, 약 70분)가 들어 있어 따로 돌리지 않아도 된다.
   - 04번(ZAP)이 가장 먼저 확인할 것이다. 메모리를 2GB로 늘린 뒤로는 **아직 돌려 보지 않았다.** 쓸 수 있는 메모리가 4GB보다 적으면 다른 프로그램을 끄고 시작한다.
   - 점검은 `.data/security`에 임시 파일을 2GB쯤 쓴다. 디스크 여유가 6GB보다 적으면 끝나기 전에 위의 3,072MB 아래로 내려갈 수 있다.
   - 05번 일부, 07, 08 일부, 15번은 운영 서버의 root 권한이 있어야 해서 `BLOCKED`나 `NOT TESTED`로 남는다. 통과로 세지 않는다. v1.1.1도 같은 까닭으로 6개 분야가 `BLOCKED`였다.
3. 실패한 것이 있으면 고치고 커밋한다. 코드가 바뀌면 보안 점검은 전부 `RETEST NEEDED`가 되므로 `scripts/security/run-all.sh`를 처음부터 다시 돌린다.
4. 모두 통과하면 VERIFICATION.md, README의 검증 표, SECURITY.md의 점검 범위, `docs/releases/v1.2.0.md`의 검증 절에 결과를 적고, 이 절과 제목의 "발행 전"을 지우고, 로드맵의 v1.2.0을 완료로 바꾼다. CHANGELOG의 날짜는 발행하는 날로 맞춘다.
5. 발행은 사용자에게 확인을 받고 한다: PR → `main` 병합 → 태그 `v1.2.0` → Release(`git archive`로 만든 소스 묶음과 `SHA256SUMS`, 모양은 v1.1.1과 같게) → 올린 파일을 새 폴더에 받아 체크섬과 빌드 확인. 운영 서버에는 올리지 않고 명령만 알려 준다.

## v1.1.1 릴리스

v1.1.0까지의 코드를 공개된 보안 점검 도구로 다시 살펴보고, 확인된 약점 20건(중간 2, 낮음 18)을 모두 고쳤다. DB에는 빈 칸(NULL 허용) 하나가 추가된다. 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.1.1 기록.

- 약점마다 무엇이 문제였고 어떻게 고쳤는지는 [보안 점검 기록](docs/security/2026-12-23-cloudflare-security-audit.md)에 있다.

## v1.1.0 릴리스

여러 명이 동시에 쓸 때 생기는 중복·유실·오류를 시험으로 재현하고 고쳤다. DB 구조 변경은 없다. 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.1.0 기록.


## v1.0.0 릴리스

HackNyang ITOC v1.0.0 — Atlas. 리눅스·네트워크·데이터베이스를 배우는 사람을 위한 완성형 예제 프로젝트로 공개했다. 계획한 개발은 끝났고 예정된 다음 Phase는 없다.

- 정식 코드 기준선: 태그 `v1.0.0`. 운영 서버도 같은 커밋으로 만든 묶음으로 올린다. 그 결과는 [Release 페이지](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.0.0)에 적는다.
- 검증 결과와 확인하지 않은 것: [VERIFICATION.md](VERIFICATION.md)의 v1.0.0 기록
- 설치와 업그레이드: [docs/OPERATIONS.md](docs/OPERATIONS.md)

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
- [x] 6. 보안·운영 (Security & Trust, 보안 점검, 배포) — 2026-12-17. 운영 첨부 파일 악성코드 검사·백업 복원 비교와 첫 업그레이드는 사용자가 실행해 확인함
- [x] 직원 접수를 5개 항목(위치·부서·이름·내선·문제 내용)으로 확정 — 2026-12-17. 운영에는 `a63aeb3`으로 반영
- [x] HackNyang Shared Foundation 1.0.0 적용, 화면 4모드 — 2026-12-17. v1.0.0에 포함. UI 감사는 아직 다시 하지 않음(RETEST NEEDED)
- [x] 7. 릴리스 v1.0.0 — 2026-12-17. 부하 시험과 기능 전수 실측은 하지 않음(NOT TESTED)
- [x] 릴리스 v1.1.0 — 2026-12-23. 동시 작업 결함 수정, 부하 시험, 화면 감사와 보안 점검 다시 실행
- [x] 릴리스 v1.1.1 — 2026-12-23. 보안 점검 도구로 찾은 약점 20건 수정
- [ ] 릴리스 v1.2.0 — 개발은 끝남, 마지막 검증 중. 편의 기능(대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰, 디자인 네 가지)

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
| ⑨ | 재부팅 후 자동 기동, 백업 실제 복원 | 재부팅 후 기동: PASS (사용자 보고, 직접 확인 아님). 백업 복원: PASS (운영 백업을 별도 DB에 복원해 비교, `6392710` 점검) |
| ⑩ | 동시 10명 부하 시험 실측 | PASS (예시 데이터, 4 vCPU 컨테이너, `fd813a0`. 2 vCPU 서버에서는 NOT TESTED) |

## 이어서 개발할 때
예정된 작업은 없다. 새 화면은 `apps/web/src/lib/nav.ts`의 `NAV`, i18n 파일 두 개(ko·en), `scripts/ui-audit.ts`의 `ROUTES`에 함께 등록한다.

### 개발 메모
- 실시간 알림(`modules/events`, 화면은 `lib/live.ts`)은 DB 트리거가 커밋된 뒤 보내는 신호를 받아 "바뀌었다"만 전한다. 새 테이블의 변경을 바로 보이게 하려면 마이그레이션에 트리거를 더한다. 직원에게 가는 신호는 직원이 볼 수 있는 변경에만 건다(내부 메모와 피드백은 신호도 보내지 않는다).
- 두 사람 시험에서 "늦게 알게 되는" 상황이 필요하면 `e2e/together.spec.ts`의 `withoutLive(page)`로 그 탭의 실시간 연결을 막는다. 그러지 않으면 화면이 먼저 새로 고쳐진다.
- E2E에서 직원으로 접수할 때는 시험마다 다른 이름을 쓴다. 한 이름과 한 주소에서 잇달아 접수하는 수에 한도가 있다.
- 자리를 바꾸는 저장은 `lockSeats`를 가장 먼저 부른다. 숫자를 보여 주는 조회도 `visibleTickets`를 건다. 숨긴 요청은 건수로도 드러나면 안 된다.
- 직원 세션(`intake/access.ts`)은 토큰 하나가 요청 하나만 연다. 시험은 `apps/api/test/intake.test.ts`에 있다. 담당자·역할·사용 여부를 바꾸는 기능을 더하면 `revokeAccessCodes`를, 직원을 퇴사 처리하는 기능을 더하면 `clearIdentity`를 함께 부른다.
- 오류를 로그에 남길 때는 `req.log.error(err, '설명')`처럼 오류를 첫 인자로 준다. `lib/logger.ts`가 DB 오류의 값을 뺀다.
- 부하 시험과 ZAP은 한 주소에서 보내므로 `RATE_LIMIT_OFF=true`로 nginx의 주소별 한도까지 끈다(`scripts/preview-nginx.sh`). E2E와 화면 감사는 한도를 켠 채 돈다.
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
- 백업을 다른 장비로 복사하는 방법 정하기(지금은 같은 VM에만 저장)

## 알려진 문제
- 유형 자동 선택은 낱말로 고르는 제안이라 틀릴 수 있다. 예: "노트북이 회사 와이파이에 연결되지 않아요"는 네트워크가 아니라 PC·노트북으로 고른다. 직원과 담당자가 바꿀 수 있다.
- 계정 잠금은 아이디 기준이라, 남의 아이디로 일부러 5회 틀려 10분간 잠글 수 있다. 감사 로그(`ACCOUNT_LOCK`)로 추적한다.
- `pnpm install` 때 `@tanstack/*  skills` 승인 안내가 나온다. 에이전트용 부가 기능이라 승인하지 않았고 동작에 영향 없다.
