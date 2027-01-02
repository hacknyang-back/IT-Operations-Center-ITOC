# 프로젝트 상태 — 2027-01-03 · 버전 1.4.0

## v1.4.0 릴리스 — 백업과 안정성

첨부 하나가 잘못돼도 DB와 멀쩡한 첨부는 백업하고, 무엇이 잘못됐는지 알린다. 읽는 도중의 재배정, 끊긴 실시간 연결, 휴대폰 검색도 고쳤다. 새 화면은 없고 DB에는 인덱스 3개만 추가된다. 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.4.0 기록, 백업이 일부 실패했을 때 할 일은 [docs/OPERATIONS.md](docs/OPERATIONS.md#백업이-일부-실패했을-때).

- 보안 점검 15개 분야와 부하 시험은 이 버전에서 다시 하지 않았다.
- 운영 서버에는 아직 올리지 않았다. 순서는 [docs/TO_VERIFY.md](docs/TO_VERIFY.md).

## v1.3.0 릴리스 — AI 보안

AI 스킬 공격에 대비해 직원의 PC 점검, 개발자 PC의 문지기, IT팀의 승인과 기록 화면, 대표용 보고서를 더했다. 막는 일은 PC가 하고 ITOC는 보여 주기만 한다. DB에는 테이블 5개와 요청 유형 하나가 추가되고 지우는 것은 없다. 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 2026-12-29 기록, 막는 것과 못 막는 것은 [docs/AI_SECURITY.md](docs/AI_SECURITY.md), 수업에서 보여 주는 순서는 [docs/AI_SECURITY_DEMO.md](docs/AI_SECURITY_DEMO.md).

- 2026-12-29에 [Release](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.3.0)로 발행했다. 태그 `v1.3.0`은 `d269e2b`이고, 공개된 파일을 새로 받아 체크섬과 빌드를 확인했다.
- 코드가 마지막으로 바뀐 커밋은 `de56551`이고 그 뒤로는 문서와 점검 결과만 바뀌었다(`scripts/code-commit.sh`로 확인).
- 보안 점검 15개 분야 중 10개가 PASS다. 나머지 5개(05 일부, 06 일부, 07, 08 일부, 15)는 ITOC가 설치된 운영 서버와 root 권한이 있어야 해서 `BLOCKED`나 `NOT TESTED`로 남았다. 통과로 세지 않는다.

발행한 뒤 같은 날 저장소 주인이 쓰던 Ubuntu 22.04 VM에서 다섯 실습을, 깨끗한 Ubuntu 22.04에서 설치부터 다섯 실습까지를, Windows 10에서 점검 프로그램을 직접 해 보았다. 결과와 하지 않은 것은 [VERIFICATION.md](VERIFICATION.md)의 맨 위 기록에 있다.

발행한 뒤에 사람이 할 일(까닭과 순서는 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)의 5번):

- [ ] Windows 10과 Windows 11 PC에서 [시험 순서](docs/AI_SECURITY_WINDOWS_TEST.md)를 하기. Windows 10의 점검 프로그램 1.4.0은 했다(2026-12-29). Windows 11과, 문지기 1.2.0을 Windows에서 돌리는 것이 남았다
- [ ] 전에 만든 작업방이 있는 VM에서 `sudo bash deploy/ai-room/setup.sh`를 다시 돌려 고친 관찰 프로그램을 넣기
- [ ] 관리자가 "계정 관리"에 IT팀 전화번호를 적고, 매뉴얼의 문구를 회사 규칙과 맞춰 보기
- [ ] 수업 전날 시연 안내를 처음부터 끝까지 해 보기. 깨끗한 Ubuntu 22.04에서는 2026-12-29에 끝까지 했다

## v1.2.1 릴리스

Atlas 그림을 핵냥 홈페이지 카드의 둥근 고양이 그림으로 바꿨다. 기능, DB, nginx 설정은 그대로다. 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.2.1 기록, 그림의 출처는 [docs/brand/ASSETS.md](docs/brand/ASSETS.md).

- 2026-12-26에 [Release](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.1)로 발행했다. 태그 `v1.2.1`은 `d4d3620`이고, 공개된 파일을 새로 받아 체크섬과 빌드를 확인했다.
- 이 버전에서 하지 않은 보안 점검 15개 분야와 설치·업그레이드 예행은 v1.3.0에서 했다. README 화면 사진은 다시 찍지 않았다.

## v1.2.0 릴리스

매일 쓰는 사람이 편하도록 대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰 메뉴, 디자인 네 가지를 더했다. DB에는 테이블 3개와 빈 칸이 추가되고 지우는 것은 없다. 기능 표는 [docs/CONVENIENCE.md](docs/CONVENIENCE.md), 내용은 [CHANGELOG.md](CHANGELOG.md), 결과는 [VERIFICATION.md](VERIFICATION.md)의 v1.2.0 기록.

- 2026-12-25에 [Release](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.2.0)로 발행했다. 태그 `v1.2.0`은 `11f8c90`이고, 공개된 파일을 새로 받아 체크섬과 빌드를 확인했다.
- 코드가 마지막으로 바뀐 커밋은 `b03804e`이고 그 뒤로는 문서와 점검 결과만 바뀌었다(`scripts/code-commit.sh`로 확인).
- 보안 점검 15개 분야 중 10개가 PASS다. 나머지 5개(05 일부, 06 일부, 07, 08 일부, 15)는 ITOC가 설치된 운영 서버와 root 권한이 있어야 해서 `BLOCKED`나 `NOT TESTED`로 남았다. 통과로 세지 않는다.
- 운영 서버에는 아직 올리지 않았다. 방법과 사람이 직접 확인할 것은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 있다(2027년 2~3월 실사용 시험 때).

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

## 로드맵

무엇을 어떤 순서로 만들었고 무엇이 남았는지 적은 표다. `PASS`는 직접 실행해 통과한 것, `BLOCKED`는 환경이 없어 실행하지 못한 것이다. 처음 보는 사람은 0번부터 차례로 읽으면 작은 뼈대가 어떻게 지금의 모습이 되었는지 따라갈 수 있다. 단계마다 막힌 점과 해결은 [개발 기록](DEV_LOG.md)에 있다.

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
- [x] 릴리스 v1.2.0 — 2026-12-25. 편의 기능(대화창, 동료에게 묻기, 실시간 알림, 자리 배치도, 휴대폰, 디자인 네 가지)과 전체 검증
- [x] 발행 문(`memory/`) — 2026-12-25. 기록이 빠진 버전 태그를 막는다. 제품의 기능은 그대로이고 다음 버전에 함께 나간다
- [x] 릴리스 v1.3.0 AI 보안 — 2026-12-29. 순서가 배울 거리다
  1. 무엇이 무서운지부터 적었다: 남이 만든 스킬이 자료를 빼 가거나 지우는 일, AI가 실수로 지우는 일
  2. 막는 곳을 정했다. ITOC가 PC에 명령을 내리면 ITOC 하나가 뚫릴 때 모든 PC가 뚫린다. 그래서 PC가 스스로 막고 ITOC는 승인 목록과 기록만 맡는다
  3. 만든 뒤에는 일부러 꺼 보고, 고장 내 보고, 다르게 써 보았다. 막는 기능은 이때 빈틈이 나온다
  4. 다른 눈으로 새 부분을 두 번, 저장소 전체를 한 번 읽어 약점 26건을 고친 다음에 내보냈다 ([전체 검토](docs/security/2026-12-29-full-security-review.md), [첫 검토](docs/security/2026-12-28-ai-security-review.md), [둘째 검토](docs/security/2026-12-29-ai-security-review.md))
- [x] 릴리스 v1.4.0 백업과 안정성 — 2027-01-03. 백업은 "실패하면 다 버리기"보다 "건질 것은 건지고 실패라고 말하기"가 낫다
- [ ] 실사용 시험 — 2027년 2~3월 예정. 운영 서버를 v1.4.0으로 올리고, root가 있어야 하는 점검과 사람 손이 필요한 확인을 한다. 순서는 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)

### 다음 할 것

- **파일이 없는 스킬을 승인할 길.** 문지기는 스킬 폴더의 해시로 승인한다. 그런데 Claude Code에 들어 있는 스킬(`eval-builder` 같은 것)과 외부 연결이 주는 스킬(`context7-mcp` 같은 것)은 PC에 파일이 없어 해시를 만들 수 없다. v1.3.0은 이런 스킬을 [막아 둔다](docs/AI_SECURITY.md#막히지만-승인할-길이-없는-것). 모르는 것은 막는 쪽이 안전하기 때문이다. 이름으로 승인하면 간단하지만, 같은 이름의 다른 스킬도 통과한다. 이 둘을 가르는 방법을 정하고 나서 만든다
- Windows 11에서의 시험, Windows 10에서 문지기와 장비 잇기
- **종결된 요청의 잘못된 첨부를 정리할 길.** 되살릴 백업이 없으면 화면에서 지울 수 없어 백업이 매일 "일부 실패"로 남는다. 관리자가 까닭을 적고 "잃어버린 첨부"로 표시하는 방법을 생각해 본다
- **첨부를 디스크에 확실히 쓰기(fsync).** 저장한 직후 전원이 나가면 빈 파일이 남을 수 있다. 지금은 백업이 이것을 찾아내기만 한다
- **저장하는 도중에 DB가 다시 시작할 때.** API가 꺼졌다가 systemd가 몇 초 뒤 다시 켠다. 조회는 v1.4.0에서 버틴다. 저장과 대시보드도 그렇게 한다
- **연결이 새지 않는지 보는 시험.** `concurrency.test.ts`의 "연결 수" 시험은 시험 계정이 다른 계정의 상태를 볼 수 없어, 새는 연결이 있어도 0으로 센다

그 밖의 새 기능은 실사용 시험에서 나온 불편을 보고 정한다.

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
| ⑩ | 동시 10명 부하 시험 실측 | PASS (예시 데이터, 2 vCPU·8GB 개발 VM, `b03804e`. 운영 서버에서는 NOT TESTED) |

## 이어서 개발할 때
남은 일은 로드맵의 "다음 할 것"에 있다. 새 화면은 `apps/web/src/lib/nav.ts`의 `NAV`, i18n 파일 두 개(ko·en), `scripts/ui-audit.ts`의 `ROUTES`에 함께 등록한다.

### 개발 메모
- AI의 "위험한 모양"은 세 곳에 있다: 점검 프로그램 둘(`apps/web/public/ai-check/`), 문지기 둘(`apps/web/public/ai-guard/`). 한 곳을 고치면 나머지도 고친다. 문지기의 판단은 `scripts/ai/guard-cases.json`, 승인 창에 보이는 까닭은 `ai.guard-program.test.ts`가 본다. 고치면 프로그램의 버전도 올린다
- 단위 시험은 DB를 쓰지 않는 파일 하나만 돌려도 시작할 때 `itoc_test`를 비운다. E2E나 화면 감사가 도는 동안에는 어떤 단위 시험도 돌리지 않는다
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
