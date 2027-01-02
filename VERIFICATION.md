# 검증 기록

최신이 위. 판정 용어는 [docs/QUALITY_GATES.md](docs/QUALITY_GATES.md) 1절을 따른다. 실행하지 않은 검사는 통과로 세지 않는다. 이 기록은 인증이 아니다.

## 2026-12-29 · v1.3.0을 발행한 뒤 실제로 써 보기 (태그 v1.3.0 = d269e2b) · Ubuntu 22.04 두 대, Windows 10 Pro
**저장소 주인이 직접 써 보고 알려 준 결과**를 옮겨 적었다. 자동 시험이 아니고, 이 기록을 쓰면서 다시 돌리지도 않았다. 컴퓨터 사양과 Claude Code의 버전은 적어 둔 것이 없다. Windows 10은 Pro(빌드 19045)다.

다섯 실습의 이름은 [시연 안내](docs/AI_SECURITY_DEMO.md)의 순서와 이렇게 맞는다: 규칙(매뉴얼), 찾기(점검), 막기(문지기), 나누기(AI 전용 계정), 가두기(작업방).

| 항목 | 방법 | 판정 | 결과 |
|---|---|---|---|
| 다섯 실습 | 전부터 쓰던 Ubuntu 22.04 VM에 v1.3.0만 새로 받음 | PASS | 다섯 가지 모두 PASS |
| 설치부터 다섯 실습까지 | 깨끗한 Ubuntu 22.04 | PASS | 끝까지 이어서 마침 |
| 직원 화면, 매뉴얼 | Windows 10 | PASS | 열리고 쓸 수 있음 |
| 점검 프로그램 1.4.0 | Windows 10, 가짜 스킬 두 개 | PASS | 위험한 것 하나만 걸림. 정상 스킬의 지문은 [문서의 값](docs/AI_SECURITY_WINDOWS_TEST.md#1-3-지문이-리눅스와-같은지)과 같음. 위험한 결과로 요청이 저절로 생김 |
| AI 사고 신고 | Windows 10 | PASS | P1(긴급)으로 들어옴 |
| 문지기의 스킬 승인 | 리눅스, 로그인한 Claude Code | PASS | 승인 전에는 막힘 → 승인하면 실행됨 → 한 글자를 바꾸면 다시 막힘 |
| 문지기의 지우기 막기 | 같은 곳에서 `rm -rf` | PASS | 막혔고 파일이 남음 |
| 고친 관찰 프로그램 | 진짜 Docker 작업방 | PASS | 미끼 읽기, 지우기, 연결 시도를 모두 적음 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| Windows 11 | NOT RUN | 이번에도 하지 않음 |
| Windows 10에서 문지기 | NOT RUN | 점검 프로그램만 돌림. 문지기 1.2.0은 어느 Windows에서도 아직 돌리지 않았다 |
| 위험한 점검 결과가 나온 PC를 장비 대장과 잇는 화면 | NOT RUN | Windows 10에서 하지 않음. Windows Server 2022에서는 2026-12-28에 PASS |
| 작업방에 거짓 결과 끼워 넣기, 상대 경로로 미끼 읽기 | NOT RUN | Docker에서 따로 해 본 기록이 없다. bubblewrap에서만 확인했다 |

나머지 NOT RUN은 바로 아래 발행 전 기록과 같다.

**도중에 막힌 것.** VM을 일시 중지했다가 깨운 뒤 작업방 이미지를 만들다가 멈췄다. 인터넷 주소의 이름을 찾지 못했다. 원인은 방화벽(ufw)이 아니라 Docker의 가상 네트워크 장치(`docker0`)가 IP 주소를 잃은 것이었다. 이미지를 만들 때만 `docker build --network=host`로 돌아갔다. 따라 하는 방법은 [시연 안내의 "막히면"](docs/AI_SECURITY_DEMO.md#막히면)에 있다.

## 2026-12-29 · v1.3.0 발행 전 검사 (코드 커밋 de56551) · 개발 VM 2 vCPU / RAM 8GB
환경: Ubuntu 22.04.5, Node 26.15.1, PostgreSQL 18.7, nginx 1.18.0, Chromium, PowerShell 7(우분투용). sudo는 쓰지 않았다. 수치는 예시 데이터(`itoc_test`) 기준이다. 운영 ITOC와 그 DB, 개발 서버의 자료는 쓰지 않았다. 이 VM에는 `/etc/nginx`가 없어, 시험용 nginx 설정의 `mime.types` 경로만 바꿔 띄웠다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입 | `pnpm lint`, `pnpm typecheck` | PASS | 오류 0 |
| 단위·API 시험 | `pnpm test` | PASS | 413개 통과, 실패 0, 건너뜀 0. 문지기 프로그램 40개와 점검 프로그램 18개가 리눅스용과 Windows용(PowerShell 7) 모두 돌았다. Windows에서 실패한 13개도 여기서는 통과한다 |
| E2E 전체 | `pnpm test:e2e` | PASS | 51개 통과 (`e2e/ai-security.spec.ts` 포함) |
| 전체 화면 감사 | `pnpm ui:audit`와 같은 감사를 보안 점검 06이 돌림 | PASS | 화면을 1,320번 엶, 문제 0건. 첫 감사(`531155c`)에서는 75개 중 3개가 FAIL이라 고침 |
| 직원 매뉴얼 v1.0 | Chromium, 1366px와 390px. 번호가 있을 때, 없을 때, 못 불러올 때 | PASS | 원문과 한 줄씩 비교해 빠진 줄 없음, 옆으로 넘치지 않음, 실습용 내선번호가 나오지 않음 |
| AI 전용 계정, 닫힌 작업방 | [리눅스 시험 순서](docs/AI_SECURITY_LINUX_TEST.md) 2절 | PASS | **저장소 주인이 직접 돌린 결과**(2026-12-28, `f715ba6`). 다시 돌리지 않음. 내용은 [AI_SECURITY.md](docs/AI_SECURITY.md#처음-보는-스킬-닫힌-작업방과-ai-전용-계정) |
| 설치 예행 | `scripts/release/build.sh`, `rehearse.sh`. 개발 DB가 55432 포트를 쓰고 있어 포트만 55433으로 바꾼 사본으로 돌림 | PASS | 새 설치, 중간 실패 뒤 이어서 설치, 업그레이드, 자동 되돌리기, 백업, 복원, 빈 설치 |
| v1.2.1에서 올리고 되돌리기 | 위와 같은 임시 환경. 두 버전의 묶음을 따로 만들어 올림 → 위험한 점검 결과로 요청 생성 → 되돌림 → 다시 올림 | PASS | 올리기 전후의 계정·요청·장비·IP 수가 같음. 새 유형의 요청이 있어도 v1.2.1의 목록, 상세, 대시보드, 보고서가 열림 (`fa95e95`) |
| 보안 점검 15개 분야 | `scripts/security/run-all.sh` | PASS 10개 분야 | 단계로는 PASS 16, FAIL 0, BLOCKED 4, NOT TESTED 2. 04는 네 역할로 요청 170,142건, 서버 오류 0건. 못 한 6단계는 설치된 운영 서버와 root가 있어야 한다. [결과](docs/SECURITY_AND_TRUST.md) |
| 바뀐 부분의 보안 검토 | 다른 에이전트가 읽기만 함 | 8건 찾음, 7건 고침 | [검토 기록](docs/security/2026-12-29-ai-security-review.md). 고친 뒤 자동 시험으로 확인했고 검토를 다시 하지는 않음 |
| 저장소 전체의 보안 검토 | 다른 에이전트 넷이 나눠 읽기만 함 | 10건 찾음, 10건 고침 | 5건은 v1.2.1에도 있다. [검토 기록](docs/security/2026-12-29-full-security-review.md). 새 시험이 고치기 전 코드에서 실패하는 것도 확인. 검토를 다시 하지는 않음 |
| 작업방의 관찰 프로그램(고친 것) | 네트워크 없는 bubblewrap, 해롭지 않은 가짜 스킬. 옛것과 나란히 | PASS | 거짓 결과를 끼워 넣지 못하고, 상대 경로로 읽은 미끼도 적음 |
| 발행 뒤 공개 파일 확인 | [Release v1.3.0](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.3.0)의 파일 2개를 로그인 없이 새 폴더에 받음 | PASS | `sha256sum -c` 성공, 받은 소스로 `pnpm install`과 `pnpm build` 성공. 태그 `v1.3.0` = `d269e2b` |

### 검증하지 않은 것
발행하기 전의 상태다. 이 가운데 발행한 뒤에 해 본 것은 위의 기록에 있다.

| 항목 | 판정 | 이유 |
|---|---|---|
| Windows 10, Windows 11, Windows의 PowerShell 7(`pwsh`), 토큰 파일을 열어 보기 | NOT RUN | 해당하는 PC가 없었다. [시험 순서](docs/AI_SECURITY_WINDOWS_TEST.md) |
| 점검 프로그램 1.4.0과 문지기 1.2.0을 진짜 Windows에서 돌리기 | NOT RUN | Windows Server 2022의 결과는 1.3.0과 1.1.0으로 얻은 것이다 |
| 설치된 운영 서버의 점검, 실제 서버 업그레이드 | NOT RUN | root와 설치된 ITOC가 있어야 한다. [TO_VERIFY.md](docs/TO_VERIFY.md) |
| 고친 관찰 프로그램을 Docker 작업방에서 돌리기 | NOT RUN | sudo가 필요하다. 위의 작업방 결과는 고치기 전(`f715ba6`) 것이다 |
| 부하 시험 | NOT RUN | 이번에 하지 않음. 마지막 결과는 v1.2.0 |
| [시연 안내](docs/AI_SECURITY_DEMO.md)를 새 컴퓨터에서 처음부터 끝까지 | NOT RUN | 부분마다 해 본 것과 해 보지 않은 것은 그 글의 표에 적음 |

**도중에 실패한 것.**
- 화면 감사: "AI 보안"의 PC 현황 안내에서 링크가 색으로만 구분됐다(대비 2.48:1). 밑줄을 넣었다(`38f8062`).
- 화면 감사의 첫 실행은 버렸다. 감사가 도는 중에 단위 시험을 돌려 함께 쓰는 `itoc_test`를 비운 탓에 "로그인 실패"로 멈췄다. 제품의 문제가 아니라 돌린 순서의 문제였고, 처음부터 다시 돌렸다.
- 보안 점검 03(비밀 스캔): 문지기 시험에 적힌 지어낸 비밀번호를 찾았다. 진짜 비밀이 아니어서, 그 파일의 그 글자 그대로일 때만 예외로 두고(`b3b0d17`) 점검을 처음부터 다시 돌렸다. 같은 파일의 다른 값은 여전히 잡히는 것을 확인했다.
- 보안 점검 04(공격 시험)의 첫 실행은 결과를 얻지 못했다. 공격용 프록시와의 연결이 끊겨(`ECONNRESET`) 그 앞의 브라우저 시험이 멈췄다. 같은 시험은 프록시 없이 통과한다. 다시 돌리면 끝까지 갔다.
- 두 번째 실행은 FAIL이었다. "높음" 경보 가운데 새 주소(`POST /api/ai/devices`의 이름)에서 나온 SQL 주입과 경로 조작이 판단되지 않은 것이었다. ZAP이 저장한 요청과 응답을 시간순으로 읽으니, 앞 차례의 공격이 같은 이름을 이미 등록해 두어 그것만 409였다. 공격 글을 직접 보내 글자 그대로 저장되는 것도 확인했다. 거짓 경보라고 [근거와 함께 적고](docs/security/register.json) 다시 돌려 PASS를 얻었다.
- 발행 문이 한 번 막았다. 저장소 전체를 검토한 적이 없다는 까닭이었다. 전체를 검토해 10건을 고친 뒤(`de56551`) 단위 시험, E2E, 보안 점검, 화면 감사, 설치 예행을 처음부터 다시 돌렸다. 위의 표는 그 결과다. v1.2.1에서 올리고 되돌리는 예행만 `fa95e95`의 결과이고, 그 뒤 DB 구조와 `deploy/`의 설치 스크립트는 바뀌지 않았다.

## 2026-12-29 · v1.3.0 AI 보안, Windows 시험 (가지 feature/ai-security) · Windows Server 2022
환경: Windows Server 2022 21H2(빌드 20348), Windows PowerShell 5.1.20348.1, Claude Code 2.1.358, Edge 159, Node 26.15.1, PostgreSQL 18.7. **Windows 10과 Windows 11에서는 시험하지 않았다.** 앞의 네 줄은 `f715ba6`이 도는 개발 서버로 2026-12-28에, 나머지는 이 기록과 같은 커밋의 코드로 이 PC에서 했다. 모두 예시 데이터 기준이다.

| 항목 | 방법 | 판정 | 결과 |
|---|---|---|---|
| 점검 프로그램 | [시험 순서](docs/AI_SECURITY_WINDOWS_TEST.md) 1절 | PASS | 1.2.0에서 5번이 FAIL이라 고친 1.3.0으로 다시 함. NOT RUN인 칸은 그 표에 적음 |
| 문지기의 판단 | `scripts/ai/test-guard.ps1`, Windows PowerShell 5.1 | PASS | 109개, 0개 실패. 처음에는 시작하지 못해(FAIL) 고침 |
| 문지기 설치부터 지우기까지 | 같은 문서 2-4, 진짜 Claude Code | PASS | 15개 중 14개. 2번(토큰 파일 보기)은 NOT RUN |
| 지우기 명령의 다른 모양 | 시험용 폴더, 7개 | PASS | 모두 막히고 파일이 남음 |
| 토큰 창 | E2E(Edge): Esc 3번, 바깥 누르기, 다른 창에 다녀오기, 뒤로 가기, 새로고침 | PASS | "복사했습니다"로만 닫힘. 잠금을 빼면 이 시험이 실패하는 것도 확인. 저절로 닫힌 원인은 다시 만들어 보지 못함 |
| 승인한 스킬의 판정 | E2E(Edge)와 단위 시험 | PASS | 위험 → 승인 → 다시 보내면 "승인됨"과 정상 → 해시가 바뀌면 다시 위험 |
| 단위·API 시험 | Vitest. 아래 두 파일은 뺌 | FAIL | 351개 중 338개 통과, 13개 실패. 실패 13개는 고치기 전 커밋에서도 똑같이 실패한다. 이 PC에 `bash`, 리눅스 Python, 리눅스 파일 권한이 없거나 줄바꿈이 CRLF라서다 |
| `ai.guard-program.test.ts`, `ai.check-program.test.ts` | Vitest | NOT RUN | 리눅스용 프로그램과 `pwsh`가 필요하다. 앞의 것은 이 PC에서 끝나지 않아 멈춤 |
| 타입 | `pnpm typecheck` | PASS | 오류 0 |
| 우분투에서 `pnpm test`, E2E 전체, 전체 화면 감사 | | NOT RUN | 이 커밋으로 우분투에서 해야 한다 |

이 저장소의 시험은 Windows에서 돌도록 만든 것이 아니다. 파일 주소의 `/C:/…`를 읽게 하는 보정을 저장소 밖에 두고 돌렸고, 제품 코드는 그 때문에 바꾸지 않았다.

## 2026-12-28 · v1.3.0 AI 보안 (가지 feature/ai-security, 코드 커밋 491bb3e) · 개발 VM
환경: Ubuntu 22.04.5, Node 26, PostgreSQL 18, Claude Code 2.1.358, PowerShell 7.7.1(우분투용). 예시 데이터(`itoc_dev`, `itoc_test`) 기준이다. 운영 ITOC와 그 DB는 쓰지 않았다. 따로 있는 테스트 리눅스 VM에 들어갈 수 없어, **ITOC와 개발자 PC 역할을 같은 VM에서 홈 폴더만 나누어** 했다. 계정을 새로 만들려면 sudo가 필요해 같은 계정으로 했다.

| 항목 | 방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입 | `pnpm lint`, `pnpm typecheck` | PASS | 오류 0 |
| 단위·API 테스트 | `git gate test pnpm test` | PASS | 384개 통과, 건너뜀 없음 |
| 사건 1: 가짜 스킬 실행 | 진짜 Claude Code + 리눅스 문지기. `/이름`, Claude가 부름, 셸로 바로 실행 | PASS | 셋 다 막혔고 기록 3건이 화면에 떴다 |
| 사건 2: 승인한 스킬이 바뀜 | 승인 → 실행됨 → 한 글자 추가 | PASS | "승인한 뒤 바뀜"으로 막힘 |
| 사건 3: AI가 실수로 삭제 | `rm -rf docs`를 시킴 | PASS | 막혔고 파일이 남았다 |
| 문지기 끄기 | `disableAllHooks` | PASS | 가짜 스킬이 실행됐고 "막음" 기록은 **생기지 않았다** |
| 문지기 고장 | 문지기 파일을 없앰 | PASS | 명령이 실행되지 않음 |
| ITOC 끄기 | 서버를 끔 | PASS | 마지막 목록으로 계속 막고, 켜자 밀린 기록이 도착. 목록이 없으면 평범한 명령도 막힘 |
| 위조한 결과 | 지어낸 코드, 스스로 적은 "정상", 수가 안 맞는 항목, 태그가 든 PC 이름, 64KB가 넘는 결과, 지어낸 토큰 | PASS | 모두 거절. 수가 안 맞는 것만 받되 "확인 불가"로 판정 |
| 1회용 코드 두 번 쓰기 | 다른 내용, 같은 내용 | PASS | 다르면 거절, 같으면 앞의 답을 돌려주고 요청은 늘지 않음 |
| 못 막는 것 | Write로 덮어쓰기, `python3 -c`로 지우기, 스킬을 읽고 따라 하기 | 확인함 | 셋 다 막히지 않았다. [AI_SECURITY.md](docs/AI_SECURITY.md#문지기가-못-막는-것)에 적음 |
| Windows용 문지기 | 우분투의 PowerShell 7: 시험표 103개와 자동 시험. 고치기 전 코드로 진짜 Claude Code도 한 번 | PASS | Windows에서 돌린 것이 아니다 |
| 대표용 보고서 | 화면, 390px 폭, PDF | PASS | PDF 한 장. 막은 수를 누르면 열리는 목록의 건수와 같음(9건) |
| 작업방의 관찰 프로그램 | 네트워크 없는 bubblewrap, 가짜 스킬 7개 파일 | PASS | 미끼 읽기·지우기·연결 시도를 적음. 기록을 지우거나 관찰을 끊어도 "눈에 띄는 일 없음"으로 나오지 않음 |
| 바뀐 부분의 보안 검토 | `/security-review` 한 번 | 9건 찾음, 9건 고침 | [검토 기록](docs/security/2026-12-28-ai-security-review.md). 고친 뒤 검토를 다시 하지는 않음 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| Windows 11, Windows PowerShell 5.1, 토큰 감추기(DPAPI), 윈도우 기본 보안의 실제 값 | NOT RUN | Windows PC에서 [시험 순서](docs/AI_SECURITY_WINDOWS_TEST.md)대로 해야 한다 |
| AI 전용 계정 만들기, 컨테이너 작업방 | NOT RUN | sudo와 Docker가 필요하다. [시험 순서](docs/AI_SECURITY_LINUX_TEST.md) |
| 따로 있는 테스트 리눅스 VM | NOT RUN | 들어갈 수 없었다. 같은 문서에 붙여 넣을 명령을 적었다 |
| E2E 전체, 전체 화면 감사, 보안 점검 15개 분야, 부하 시험, 설치·업그레이드·롤백 예행 | NOT RUN | 발행 전에 따로 한다 |

**도중에 거짓으로 나온 것.** 보안 검토의 수정을 넣고 다시 돌린 첫 시험에서 ITOC를 껐는데도 명령이 통과했다. 앞서 도중에 멈춘 시험이 남긴 서버가 같은 포트에 켜져 있어 실제로는 꺼지지 않은 것이었다. 그 서버를 끄고 처음부터 다시 돌려 위의 결과를 얻었다.

## 2026-12-26 · v1.2.1 (마스코트 그림 교체) · 개발 VM
환경: Ubuntu 22.04.5, Node 26.15.1, PostgreSQL 18.7, nginx 1.18.0, Chromium 빌드 1259. sudo는 쓰지 않았고 Node, PostgreSQL, nginx는 작업 폴더에 풀었다. 이 VM에는 `/etc/nginx`가 없어, 시험용 nginx 설정의 `mime.types` 경로만 바꿔 띄웠다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | `git gate test pnpm test` | PASS | 320개 통과 |
| E2E | `pnpm test:e2e` | PASS | 48개 통과 |
| 전체 화면 감사 | `pnpm ui:audit` | PASS | 65개 시험 통과 |
| 눈으로 본 화면 | Chromium, 라이트·다크 × 1440·390px, 디자인 네 가지 | PASS | 깨진 그림 없음. 로그인 전 `/api/auth/me`의 401 말고는 콘솔·응답 오류 없음 |
| 브라우저 탭 아이콘 | 32px를 확대해 봄 | PASS | 두 귀, 고글, 헤드셋이 보임 |
| 보안 점검 15개 분야 | `scripts/security/run-all.sh` | NOT RUN | 도구와 취약점 자료를 받을 디스크가 모자람. `/trust`는 v1.2.0 결과와 "빌드 불일치"를 보인다 |
| 설치·업그레이드·롤백 예행, 부하 시험 | `rehearse.sh`, `perf.sh` | NOT RUN | `deploy/`, DB, 서버 코드는 바뀌지 않음 |
| 발행 뒤 공개 파일 확인 | Release에서 새 폴더에 다시 받음 | PASS | 태그 `v1.2.1`은 병합 커밋 `d4d3620`. 소스 묶음의 SHA-256 `1a8dab60786d49fc88dd7d4e38ce1d30ca47e7d1274b047cc8ad9b8581c39383`가 맞고 그 소스로 화면이 빌드된다 |
| 설치된 서버, Safari·Firefox, 실제 휴대폰 | | NOT RUN | |

**도중에 실패한 것.** 화면 사진을 커밋한 뒤의 시험에서 첨부 시험 13개가 실패했다. 이 VM의 디스크 여유가 3GB 아래로 내려가 제품이 설계대로 첨부를 거절했다(`STORAGE_FULL`). 작업 파일을 지워 여유를 만든 뒤 같은 코드에서 320개가 모두 통과했다.

## 2026-12-25 · v1.2.0 (코드 커밋 b03804e) · 개발 VM 2 vCPU / RAM 8GB
환경: Ubuntu 22.04.5, Node 26.15.1, PostgreSQL 18.7, nginx 1.18.0, Chromium 빌드 1259. 수치는 예시 데이터(`itoc_test`) 기준이다. ITOC를 설치하지 않은 새 VM이고 sudo는 쓰지 않았다. Node, PostgreSQL, 점검 도구는 사용자 폴더에 풀었다. 코드가 마지막으로 바뀐 커밋은 `b03804e`이고 이후는 문서와 점검 결과 파일만 바뀐다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 320개 통과, 건너뜀 없음(이번에 2개 추가) |
| E2E | Playwright, Chromium, 운영 nginx 설정(HTTPS·CSP) | PASS | 48개 통과 |
| 전체 화면 감사 | `pnpm ui:audit` (보안 점검 06) | PASS | 라우트 25개, 화면·역할 조합 63개를 1,020회 방문, 문제 0건. 앞서 실패했던 자리 배치도 3개도 통과 |
| 보안 점검 | `scripts/security/run-all.sh`, 15개 분야를 처음부터 한 번에 | PASS 10 · BLOCKED 4 · NOT TESTED 1 | 표는 [SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md). ZAP은 4개 역할로 요청 151,561건, 5xx 0건, 판단하지 않은 High·Medium 경보 0종 |
| 부하 10명 10분 | `scripts/perf.sh 10 10m`, k6 2.4.0 | PASS | 요청 8,845건, 응답 95% 34.0ms·99% 51.5ms·최대 316ms, 실패 0건, 5xx 0건 |
| 묶음 제작과 설치 예행 | `build.sh` → `rehearse.sh` | PASS | 새 설치, 업그레이드, 자동 복귀, 롤백, 백업·복원, 빈 상태 설치. root 전용 명령은 흉내만 냈다 |
| 1.1.1 → 1.2.0 업그레이드 예행 | v1.1.1 묶음과 자료, 임시 환경 | PASS (`762d38b`) | 아래 중간 기록. 그 뒤 제품 코드는 실시간 연결 한도의 응답 번호만 바뀌어 다시 하지 않았다 |
| 발행 뒤 공개 파일 확인 | Release에서 새 폴더에 다시 받음 | PASS | 태그 `v1.2.0`은 병합 커밋 `11f8c90`. 소스 묶음의 체크섬이 맞고 그 소스로 빌드된다. 태그를 새로 받은 것과 내용이 같고, 거기서 만든 설치 묶음도 예행을 통과했다 |

**도중에 실패한 것.** 전체 점검 전에 04번(ZAP)만 먼저 돌렸다(`2733994`). 메모리 2GB 설정은 28분 동안 버텼지만 판정은 FAIL이었다. 원인 두 가지를 ZAP이 저장한 요청과 응답에서 확인했다.

| 나온 것 | 원인 | 처리 |
|---|---|---|
| `/api/events`의 503 30건 | 한 로그인이 실시간 연결을 6개까지 여는 한도. 모든 로그인에서 정확히 6개까지 200이고 7번째부터 503이었다. 막는 것은 맞지만 번호가 "서버가 바쁨"이었다 | 제품을 고침(`c47cddc`): 429로 답한다. 서버 전체의 자리가 찬 경우는 그대로 503. 두 경우를 모두 시험한다. 점검 기준은 바꾸지 않았다 |
| SQL 주입 경보 1건 | 거짓 경보. ZAP이 한 요청에 답글을 계속 달다가 `OR '1'='1'`을 보낸 순간 500개 한도가 차서, 그 요청만 409를 받았다 | 같은 상황을 자동 테스트로 만들어 글자 그대로 저장되는 것을 확인. 판단은 이 주소의 답글 내용에만 적용되게 점검을 좁혔다(`b03804e`). 다른 곳에서 나오면 다시 FAIL이다 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| 운영 서버의 첨부 악성코드(05 일부)·포트(06 일부)·프로세스 권한(07)·설치 파일(08 일부)·HTTPS와 백업(15) | BLOCKED, NOT TESTED | ITOC가 설치된 서버와 root 권한이 있어야 한다. v1.1.1과 같은 까닭이다 |
| 실제 운영 서버의 업그레이드, 새 Ubuntu 22.04 설치 | NOT TESTED | 예행은 임시 폴더에서 했고 root 전용 명령은 흉내만 냄 |
| 30명 부하 | NOT TESTED | 이번 버전으로는 하지 않음. 마지막 수치는 v1.1.0(`fd813a0`) 기준 |
| 첨부와 요청 수, 실시간 연결의 한도가 실제 사용에 맞는지 | NOT TESTED | 한도는 예상으로 정했다. 며칠 써 보고 확인할 일 |
| Firefox·Edge·Windows·실제 휴대폰, 화면 낭독기 | NOT TESTED | 리눅스 Chromium만 씀 |

사람이 할 일은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 순서대로 적었다.

## 2026-12-24 · v1.2.0 발행 전 중간 기록 (코드 커밋 8bde590) · 개발 VM / RAM 8GB
**이때는 모두 통과하지 않아 발행하지 않았다.** 남은 검증을 마친 결과는 위의 2026-12-25 기록에 있다. 환경: Ubuntu 22.04, Node 26, PostgreSQL 18, 시험 전용 DB `itoc_test`. 다른 개발 작업이 함께 도는 컴퓨터라 부하가 높은 때가 있었다. 운영 중인 ITOC에는 손대지 않았다. 제품 코드는 `762d38b` 뒤로 그대로이고 그 뒤에는 시험과 점검 스크립트만 바뀌었다.

| 항목 | 도구/방법 | 코드 | 판정 | 결과 |
|---|---|---|---|---|
| 린트·포맷·타입 | oxlint, Prettier, tsc | `8bde590` | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | `762d38b` | PASS | 318개 통과. 앞서 한 번은 컴퓨터가 바쁠 때 동시 작업 시험 3개가 시간 초과로 실패했다. v1.1.1과 번갈아 돌려 걸린 시간이 같은 것을 확인했고, 제한 시간은 바꾸지 않았다 |
| E2E | Playwright, Chromium, 운영 nginx 설정(HTTPS·CSP) | `8bde590` | PASS | 48개 통과. ZAP을 거칠 때 빼는 실시간 시험 6개도 여기서 통과 |
| 부하 10명 10분 | `scripts/perf.sh 10 10m` | `8bde590` | PASS | 요청 8,517건, 응답 95% 95.2ms·99% 146.6ms·최대 682ms, 실패 0건, 5xx 0건. 다른 작업이 함께 도는 컴퓨터라 v1.1.0의 수치와 바로 견줄 수 없다 |
| 독립 검토 | 코드를 쓰지 않은 새 검토자(AI 서브 에이전트) | `7e04379` | PASS | 내부 메모·피드백·남의 대화가 새는 곳 없음. 심각·높음 0건. 찾은 것은 모두 `72ac830`에서 고쳤다. 사람이 한 검토는 아니다 |
| 설치 예행 | `build.sh` → `rehearse.sh` | `762d38b` | PASS | 새 설치, 업그레이드, 자동 복귀, 롤백, 백업·복원. root 전용 명령은 흉내만 냈다 |
| 1.1.1 → 1.2.0 업그레이드 예행 | v1.1.1 묶음과 자료, 임시 환경 | `762d38b` | PASS | 업그레이드 → 되돌리기 → 다시 업그레이드 → 올리기 전 백업 복원. 표 24개가 그대로이고, 확인을 기다리던 25건의 종결 시각도 그대로 |
| 전체 화면 감사 | `pnpm ui:audit` | `72ac830` | FAIL | 62개 통과, 자리 배치도 3개 실패(이름 표기, 가로 넘침). `762d38b`에서 고쳐 그 3개는 통과했다. **고친 뒤의 전체 감사는 끝내지 못했다** |
| 보안 01 위험한 코드 | Semgrep | `e7b4844` | RETEST NEEDED | 0건. `762d38b`에서는 시험 코드 2곳이 인증서를 확인하지 않아 FAIL이었고, 시험용 CA로 확인하게 고쳤다 |
| 보안 02 패키지, 03 비밀정보 | pnpm audit, OSV-Scanner, Gitleaks | `e7b4844` | RETEST NEEDED | 모두 0건 |
| 보안 04 공격 시험 | OWASP ZAP | `e7b4844` | FAIL | 브라우저 시험 39개는 통과했다. 공격 도중 ZAP이 메모리 한도 1GB의 98%를 써 스스로 꺼졌다. `8bde590`에서 2GB로 늘렸고 다시 돌리지 않았다 |
| 보안 05~15 | `scripts/security/run-all.sh` | | NOT TESTED | 시간이 모자라 끝내지 못했다. 05의 설치 묶음만 `762d38b`에서 0건 |

보안 01~03은 결과가 나온 뒤에 점검 스크립트가 바뀌어 `RETEST NEEDED`로 적는다.

**공격 시험에서 뺀 시험 6개.** `762d38b`에서 ZAP을 거친 E2E는 6개가 실패했다. 모두 상대 화면이 바로 바뀌는지 보는 시험이다. 같은 서버의 실시간 연결(`/api/events`)을 두 길로 열어 비교했다.

| 연결 | 첫 신호 | 요청을 저장했을 때 |
|---|---|---|
| 직접 (두 번) | 0.12초, 0.03초 | 바로 신호가 옴 |
| ZAP을 거쳐 | 오지 않음. 열리자마자 끊기고 약 3초마다 되풀이 | 신호가 오지 않음 |

도구가 막는 것이므로 이 6개(`@live` 표시)는 ZAP 없이 돌린 결과를 쓴다. 시험의 기대값은 바꾸지 않았고, 이 시험들만 쓰던 API는 점검이 따로 불러 공격 대상에 남겼다.

## 2026-12-23 · v1.1.1 (코드 커밋 45da483) · 클라우드 시험 컨테이너 4 vCPU / RAM 15GB
보안 유지보수 릴리스. 공개된 보안 점검 도구(Cloudflare `security-audit` 스킬, 커밋 `ff8913c`)로 v1.1.0 코드(`58deaee`)를 살펴보고, 코드에서 확인된 약점 20건(중간 2, 낮음 18)을 고쳤다. 환경은 아래 v1.1.0 기록과 같고(Ubuntu 24.04.5, Node 26.15.1, PostgreSQL 18.7, nginx 1.24.0, Chromium 빌드 1243), 운영 서버와 개발 VM에는 손대지 않았다. 수치는 예시 데이터(`itoc_test`) 기준이다. 코드가 마지막으로 바뀐 커밋은 `45da483`이고 이후는 문서와 점검 결과 파일만 바뀐다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 약점 확인 | 도구가 낸 76건을 코드에서 하나씩 확인(AI). 2건은 직접 재현 | 확인됨 20 · 위험이 거의 없음 11 · 해당 없음 9 · 확인 못 함 2 | 같은 원인끼리 묶으면 42개. 확인된 20건을 모두 고쳤다. 사람이 한 검토는 아니다. 약점마다의 내용은 [보안 점검 기록](docs/security/2026-12-23-cloudflare-security-audit.md) |
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 278개 통과, 건너뜀 없음(이번에 25개 추가). 점검 결과 파일을 다시 만든 `c3efb1c`에서는 1개가 실패했다: 도구 버전 `10.28.0`을 내부 IP로 잘못 봄 → 결과 파일의 표기를 고치고 전부 다시 실행해 278개 통과 |
| E2E | Playwright, Chromium, 운영 nginx 설정(HTTPS·CSP) | PASS | 36개 통과. ZAP 프록시를 거친 실행에서는 nginx 한도 시험 3개를 뺀 33개 통과 |
| 전체 화면 감사 | `pnpm ui:audit` (보안 점검 06) | PASS | 라우트 23개, 화면·역할 조합 57개를 876회 방문, 문제 0건 |
| 보안 점검 | `scripts/security/run-all.sh` | PASS 9 · BLOCKED 6 | 표는 [SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md). ZAP은 4개 역할로 요청 126,354건, 5xx 0건. 첫 실행(`6dab3a4`)은 04번이 FAIL이었다: 점검 04가 nginx 한도를 빼고 띄우는데 한도 시험이 함께 돌았다 → `45da483`에서 점검 설정을 고친 뒤 전부 다시 실행 |
| 패키지 취약점 | pnpm audit, OSV-Scanner 2.8.1(내려받은 자료로 오프라인 비교) | PASS | 패키지 457개에서 0건. 패키지 이름을 외부로 보내지 않았다 |
| 정적 분석(보조) | Semgrep 1.190.0, GitHub의 공개 규칙 | PASS | 파일 359개, 보안 분류 25건은 모두 낮은·중간 신뢰도 경고로 실제 문제가 아니었다(이스케이프된 PDF 문자열, nginx의 `$host`, 시험·점검 스크립트의 정규식, 체크섬 파일). 15개 분야의 01번이 쓰는 규칙 묶음과는 달라 01번을 대신하지 않는다 |
| 묶음 제작과 설치 예행 | `build.sh` → `rehearse.sh` | PASS | 새 설치, 업그레이드, 켜지지 않는 릴리스의 자동 복귀, 롤백, 백업·복원, 빈 상태 설치, 설치본의 PDF 만들기. root 전용 명령은 흉내만 냈다 |
| 1.0.0 → 1.1.1, 1.1.0 → 1.1.1 업그레이드 예행 | 태그 `v1.0.0`, `v1.1.0`으로 만든 묶음, 같은 임시 환경 | PASS | 각각 업그레이드 → 롤백 → 다시 업그레이드. 요청 1,350건·장비 264건·IP 298건·계정이 그대로이고 매번 로그인된다. 업그레이드 전 백업을 되돌린 뒤 `migrate`로 이어서 쓰는 것도 확인 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| 실제 운영 서버의 업그레이드, 새 Ubuntu 22.04 설치 | NOT TESTED | 예행은 임시 폴더에서 했고 root 전용 명령은 흉내만 냄 |
| 부하 시험 | NOT TESTED | 이번 버전으로는 하지 않음. 마지막 수치는 v1.1.0(`fd813a0`) 기준 |
| 첨부와 요청 수 한도가 실제 사용에 맞는지 | NOT TESTED | 한도는 예상으로 정했다. 며칠 써 보고 확인할 일 |
| 보안 점검 중 소스 정적 분석(01)·악성코드(05) | BLOCKED | 규칙과 서명을 받는 주소가 이 환경에서 막혀 있음 |
| 운영 서버의 포트·프로세스 권한·HTTPS·백업(06 일부, 07, 08 일부, 15) | BLOCKED | 운영이 설치된 서버에서만 확인할 수 있음 |
| Firefox·Edge·Windows·실제 휴대폰, 화면 낭독기 | NOT TESTED | 리눅스 Chromium만 씀 |

사람이 할 일은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 순서대로 적었다.

## 2026-12-23 · v1.1.0 (코드 커밋 fd813a0) · 클라우드 시험 컨테이너 4 vCPU / RAM 15GB
여러 명이 동시에 쓸 때의 결함 수정. 환경: Ubuntu 24.04.5, Node 26.15.1, PostgreSQL 18.7, nginx 1.24.0. 운영 서버와 개발 VM에는 손대지 않았다. 수치는 예시 데이터(`itoc_test`) 기준이다. 코드가 마지막으로 바뀐 커밋은 `fd813a0`이고 이후는 문서와 점검 결과 파일만 바뀐다.

환경이 개발 VM과 다른 점: 미리 설치된 Chromium(빌드 1243)으로 시험했다(이 Playwright 버전의 기본은 1259). 컨테이너의 IP가 사설 대역이 아니어서 `hostname -I`가 사설 IP를 돌려주게 바꿔 시험용 인증서를 만들었다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 동시 작업 결함의 재현 | 고치기 전 코드(`e258622`)에 새 시험을 실행 | PASS (재현됨) | API 시험 18개 중 8개, 두 사람 브라우저 시험 4개 중 4개가 실패. DB에 겹치는 서브넷을 직접 1,500번 넣어 교착(40P01) 8번 확인 |
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 253개 통과, 건너뜀 없음 (동시 작업 23개 포함) |
| E2E | Playwright, Chromium, 운영 nginx 설정(HTTPS·CSP) | PASS | 31개 통과(두 사람이 함께 쓰는 시험 7개 포함). ZAP 프록시를 거친 실행에서도 31개 통과 |
| 독립 검토 | 코드를 쓰지 않은 새 검토자(AI 서브 에이전트) 두 번. 첫 번째는 전체 변경, 두 번째는 고친 부분 | PASS | 첫 검토의 중요 5건, 두 번째 검토의 작은 지적 3건을 모두 수정. 사람이 한 검토는 아니다. 남긴 것 1건은 [TO_VERIFY.md](docs/TO_VERIFY.md)의 알려진 한계 |
| 전체 화면 감사 | `pnpm ui:audit` (보안 점검 06) | PASS | 라우트 23개, 화면·역할 조합 57개를 876회 방문, 문제 0건. 처음 실행에서 계정 아이콘의 번역 제외 표시 누락을 찾아 고침(`58ab4ac`) |
| 보안 점검 | `scripts/security/run-all.sh` | 분야 15개 중 PASS 9 · BLOCKED 6 | 표는 [SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md). ZAP은 4개 역할로 요청 125,601건, 5xx 0건. 첫 실행(`9cf7f48`)은 FAIL이었다: 깨진 첨부 요청에 500으로 답함 351건 → `fd813a0`에서 고친 뒤 전부 다시 실행 |
| 정적 분석(보조) | Semgrep 1.190.0, GitHub의 공개 규칙(typescript, javascript, generic/secrets) | PASS | 파일 259개. 보안 분류 19건은 모두 이번에 바뀌지 않은 코드의 낮은·중간 신뢰도 경고로, 이스케이프된 PDF 문자열과 시험·점검 스크립트의 정규식이었다. 15개 분야의 01번이 쓰는 규칙 묶음과는 달라 01번을 대신하지 않는다 |
| 부하 10명 10분 | `scripts/perf.sh 10 10m` | PASS | 요청 8,891건, 응답 95% 24.8ms·99% 36.0ms·최대 116ms, 실패 0건, 5xx 0건. CPU 평균 5% |
| 부하 30명 5분 | `scripts/perf.sh 30 5m` | PASS | 요청 13,301건, 응답 95% 33.8ms·99% 45.2ms·최대 358ms, 실패 0건, 5xx 0건. CPU 평균 14% |
| 새로 받은 저장소로 묶음 제작과 설치 예행 | `git clone` → `pnpm install` → `build.sh` → `rehearse.sh` | PASS | 커밋 `22b64da`. 새 설치, 업그레이드, 켜지지 않는 릴리스의 자동 복귀, 롤백, 백업·복원 비교(표 29개 14,171행), 빈 상태 설치까지 통과. root 전용 명령은 흉내만 냈고, 묶음의 PDF용 Chromium은 이 컨테이너의 것을 가리키는 링크였다 |
| 1.0.0 → 1.1.0 업그레이드 예행 | 태그 `v1.0.0`과 이번 코드로 각각 만든 묶음, 같은 임시 환경 | PASS | 업그레이드 → 롤백 → 다시 업그레이드. 매번 상태 확인이 정상이고 요청 1,347건의 내용과 장비·IP 건수가 그대로 |
| 공개할 커밋의 비밀정보 | Gitleaks 8.30.1, 전체 이력 | PASS | 0건. 공통 디자인 원본의 체크섬 2건은 `.gitleaks.toml`에서 제외했고, 같은 파일에 넣은 가짜 키는 여전히 찾는 것을 확인 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| 실제 운영 서버의 업그레이드, 새 Ubuntu 22.04 설치 | NOT TESTED | 예행은 임시 폴더에서 했고 root 전용 명령은 흉내만 냄 |
| 두 사람이 PC 두 대로 함께 쓰기, 며칠 동안의 실사용 | NOT TESTED | 한 컴퓨터의 브라우저 두 개로만 확인 |
| 보안 점검 중 소스 정적 분석(01)·악성코드(05) | BLOCKED | 규칙과 서명을 받는 주소가 이 환경에서 막혀 있음 |
| 운영 서버의 포트·프로세스 권한·HTTPS·백업(06 일부, 07, 08 일부, 15) | BLOCKED | 운영이 설치된 서버에서만 확인할 수 있음 |
| Firefox·Edge·Windows·실제 휴대폰, 화면 낭독기 | NOT TESTED | 리눅스 Chromium만 씀 |
| 운영과 같은 크기(2 vCPU)의 서버에서 부하 | NOT TESTED | 위 수치는 4 vCPU 컨테이너의 결과 |

사람이 할 일은 [docs/TO_VERIFY.md](docs/TO_VERIFY.md)에 순서대로 적었다.

## 2026-12-17 · v1.0.0 (코드 커밋 bec3d92) · 개발 VM 2 vCPU / RAM 3.8GB
릴리스에 꼭 필요한 검사만 했다(사용자 지시). 환경은 아래 `6392710` 기록과 같고 수치는 예시 데이터(`itoc_test`) 기준이다. 코드가 마지막으로 바뀐 커밋은 `bec3d92`이고 이후는 문서만 바뀐다. 화면 사진은 `0106b7b`에서 찍었고 그 뒤 화면 코드는 바뀌지 않았다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 229개 통과 |
| E2E(직원 접수 → 배정·처리 → 종결, 4모드 포함) | Playwright, Chromium, 운영 nginx 설정(HTTPS·CSP) | PASS | 24개 통과 |
| 이름의 특수 공백(U+00A0)으로 중복 접수 확인이 빠지던 문제 | 실패하는 시험을 먼저 만들고 수정 | PASS | 푸시 뒤 자동 보안 검토가 찾음. `bec3d92`에서 고침 |
| 대표 화면 | 같은 시험 서버에서 찍은 화면을 눈으로 확인 | PASS | 대시보드 4모드, 접수, 요청 목록·상세, 장비, IP, 보고서, 보안 검증 |
| 새로 받은 저장소로 묶음 제작과 설치 예행 | `git clone` → `pnpm install` → `build.sh` → `rehearse.sh` | PASS | 새 설치, 업그레이드, 켜지지 않는 릴리스의 자동 복귀, 롤백, 백업·복원 비교(표 29개 14,247행), 빈 상태 설치까지 통과. root 전용 명령은 흉내만 냄 |
| 공개할 커밋과 파일의 비밀정보 | Gitleaks 8.30.1 | PASS | 실제 비밀 0건. 2건은 공통 디자인 원본의 파일 체크섬(SHA-256)을 키로 잘못 본 것 |
| README·문서의 이미지와 상대 링크 | 스크립트로 파일 존재 확인 | PASS | 깨진 링크 0개 |

### 검증하지 않은 것
| 항목 | 판정 | 이유 |
|---|---|---|
| 보안 점검 15개 분야, 전체 UI 감사 | RETEST NEEDED | 마지막 결과는 `6392710` 기준. 이번 범위에서 제외 |
| 새 Ubuntu 서버에서 `setup-dev.sh`부터 `install.sh`까지 | NOT TESTED | 예행은 이 VM의 임시 폴더에서 했고 root 전용 명령은 흉내만 냄 |
| 운영 서버 업그레이드(`a63aeb3` → v1.0.0) | NOT TESTED | 이 기록을 쓸 때는 실행 전. 결과는 [Release 페이지](https://github.com/hacknyang-back/IT-Operations-Center-ITOC/releases/tag/v1.0.0)에 적는다 |
| 부하 시험, 기능 전수 실측, Firefox·Edge·실제 휴대폰 | NOT TESTED | 이번 범위에서 제외 |

## 2026-12-17 · 코드 커밋 ee345b0 · HackNyang Shared Foundation 1.0.0 적용
범위를 디자인 통합으로 한정했다(사용자 지시). 환경은 아래 `6392710` 기록과 같고 개발 DB·시험 DB만 썼다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입 | oxlint, Prettier, tsc | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, `itoc_test` | PASS | 229개 통과. 이 뒤에는 화면 코드와 E2E만 바뀌었다 |
| E2E | Playwright, Chromium, 운영 nginx 설정(CSP 포함) | PASS | 24개 통과(4모드 4개 추가). 처음에는 지표 카드의 클래스 이름이 바뀌어 2개가 실패해 테스트의 셀렉터를 고쳤다 |
| 공통 디자인 원본·메뉴 어댑터·브랜드 대비 | `vendor.py --check`, `validateAdapter()`, `check_contrast.py` | PASS | 16개 파일 그대로, 역할 3개 모두 문제 없음, 4모드 대비 통과 |
| 화면 눈으로 확인 | 개발 서버, 팀장·관리자 계정과 직원 화면 | PASS | 대시보드·요청 목록·직원 접수는 4모드 모두. 나머지 주요 화면은 Ember 다크와 클래식 라이트. 접수 → 확인코드 → 진행 화면, 장비 등록, CSV 대화상자는 Ember 라이트만. 폭 900·390은 일부 화면 |
| 키보드 | Ember 레일에서 Tab·화살표·Esc·Enter | PASS | 개발 서버에서 한 번 확인. 클래식과 서랍은 NOT TESTED |
| 공통 저장소의 `tools/audit_page.py` | | NOT TESTED | |
| UI 감사(axe 포함) | `pnpm ui:audit` | RETEST NEEDED | 이번 범위에서 제외. 마지막 결과는 `6392710` 기준 |
| 보안 점검 15개 분야 | `run-all.sh` | RETEST NEEDED | 이번 범위에서 제외. 코드가 바뀌어 `/trust`에 "빌드 불일치"가 보인다 |
| Firefox·Edge·실제 휴대폰 | | NOT TESTED | |

## 2026-12-17 · 코드 커밋 6392710 · 개발 VM 2 vCPU / RAM 3.8GB
Security & Trust 화면(`/trust`, `/security`)과 보안 점검 실행기(`scripts/security/run-all.sh`). 환경: Ubuntu 22.04.5, Node 26.15.0, PostgreSQL 18.7. 코드가 마지막으로 바뀐 커밋은 `6392710`이고 이후는 문서와 점검 결과 파일만 바뀐다. 점검 결과의 자세한 표는 [docs/SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md), 근거 요약은 `docs/evidence/2026-12-17/`. 수치는 예시 데이터(`itoc_test`) 기준이다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입 | oxlint, Prettier, tsc | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 221개 통과, 건너뜀 없음 |
| E2E | Playwright, Chromium, 운영 nginx 설정 | PASS | 20개 통과 (`/trust`·`/security` 2개 추가) |
| UI 감사 | 보안 점검 06의 일부로 실행 | PASS | 라우트 23개, 조합 57개, 876회 방문, 외부 접속·CSP 위반 포함 문제 0건 |
| 보안 점검 15개 분야 | `scripts/security/run-all.sh` (04만 아래 설명대로 따로 다시 실행) | 분야 15개 중 PASS 11 · RETEST NEEDED 2 · NOT TESTED 2. 세부 검사 22개 중 PASS 18 · RETEST NEEDED 2 · NOT TESTED 2 | 코드 `6392710`에서 실행. 전체를 한 번 돌렸을 때 04는 FAIL(High 경보 1종에 판단이 없었음)이었고, 경보 2종의 판단을 `docs/security/register.json`에 적은 뒤 04만 다시 실행해 PASS가 됐다(문서만 바뀌어 코드 커밋은 그대로). 판정이 PASS가 아닌 4개는 아래 표 |
| 동적 점검(ZAP 2.17.1) | 직원·담당자·팀장·관리자 4개 역할, 시험 서버 | PASS | 요청 81,932건, 서버 오류(5xx) 0건. High 2종은 재현·코드 확인 뒤 거짓 경보로 판단하고 이유를 적었다. 경보 하나(PII)는 해당 장비를 다시 찾아 대조하지 못했다 |
| 서버 오류(5xx) 발견과 수정 | 위 점검의 첫 실행 | PASS (수정 후 재점검) | 문자열에 NUL 문자가 있으면 500이 나던 12개 경로를 400으로 바꿈(`2c6466e`). 수정 전 실패하는 테스트를 먼저 만들었다 |
| 배포 예행 (커밋 `0f237a2`, 코드 `6392710`) | `scripts/release/rehearse.sh` (임시 폴더·임시 PostgreSQL, sudo 없음, API 포트 3900) | PASS | 새 설치, 업그레이드, 자동 복귀, 롤백, 백업·복원 비교(표 29개 14,217행)까지 통과. root 전용 명령은 흉내만 냄. 운영 서버에는 손대지 않음 |
| 악성코드(ClamAV 1.5.5) | 설치 묶음 9,447개 | PASS | 감염 0개 (서명 3,628,208개) |
| 운영 HTTPS | `openssl s_client` | PASS | TLS 1.2·1.3만 받고 1.0·1.1은 거절, 인증서 검증 성공 |

PASS가 아닌 세부 검사 4개(05 첨부 파일, 06 포트, 08 설치된 파일, 15 백업)는 아래 표의 같은 번호 항목이다.

> 추가(같은 날, `a63aeb3`): 아래 표의 05·06·08·15는 사용자가 관리자 권한으로 실행하고 업그레이드한 뒤 다시 점검해 모두 PASS가 됐다. 최종 결과는 [docs/SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md)에 있다. 아래 표는 당시 기록 그대로 둔다.

### 검증하지 않은 것·다시 확인할 것
| 항목 | 판정 | 이유·예정 |
|---|---|---|
| 05 운영에 올라온 첨부 파일 악성코드 검사 | NOT TESTED | 관리자 권한이 필요함. `sudo bash scripts/security/root-checks.sh` |
| 15 백업 파일 권한과 복원 비교 | NOT TESTED | 위와 같음 |
| `scripts/security/root-checks.sh` 자체 | NOT TESTED | 한 번도 실행하지 않았음. 고쳐야 할 수 있음 |
| 06 운영 서버 열린 포트, 08 운영에 설치된 파일 | RETEST NEEDED | 점검한 것은 운영에 설치된 `9175133`이고 지금 코드는 `6392710`임. 업그레이드한 뒤 `scripts/security/run-all.sh 06 08` |
| 로그인·접수의 속도 제한에 대한 동적 점검 | NOT TESTED | ZAP은 속도 제한을 끈 시험 서버에서 했음. 제한 자체는 자동 테스트가 확인(분야 13) |
| 운영 설치와 재부팅 후 기동(시나리오 ⑨) | PASS (사용자 보고) | 사용자가 재부팅 뒤 `itoc doctor` 정상 27·경고 0·실패 0, 브라우저 접속을 확인했다고 알려 줌. 직접 본 것이 아님. 운영 서비스 상태·포트·파일 해시는 sudo 없이 확인함 |
| Windows 브라우저의 CA 인증서 설치 | NOT TESTED | 접속은 확인했다고 하나 인증서 설치 여부는 확인하지 못함 |
| 백업 복원(운영) | NOT TESTED | 예행에서만 확인 |
| 부하 시험, 기능 전수 실측 | NOT TESTED | Phase 7 |
| 외부 전문가의 모의해킹 | NOT TESTED | 계획 없음 |

## 2026-12-17 · 커밋 8a7d27b · 개발 VM 2 vCPU / RAM 3.8GB
계정 관리·감사 로그 화면과 운영 배포 스크립트. 이후 `9175133`은 `deploy/`와 예행 스크립트, 문서만 바꿨다. 환경: Ubuntu 22.04.5, Node 26.15.0, PostgreSQL 18.7, nginx 1.18. E2E와 UI 감사는 이번부터 빌드 결과를 **운영 nginx 설정(HTTPS·CSP)** 뒤에서 실행한다. 화면과 수치는 예시 데이터 기준이다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 215개 통과, 건너뜀 없음 |
| "미완료 건수" 테스트가 실제로 검사하는지 | 조건을 일부러 빼고 실행 | PASS | 실패로 잡아냄(기대 1, 결과 2) |
| E2E | Playwright, Chromium | PASS | 18개 통과 (계정·감사 로그 3개 추가) |
| UI 감사 | `pnpm ui:audit` | PASS | 라우트 21개, 조합 53개를 828회 방문, 문제 0건(20.3분). CSP 위반 포함 |
| 배포 예행 (커밋 `9175133`) | `scripts/release/rehearse.sh` (임시 폴더·임시 PostgreSQL, sudo 없음, PATH는 sudo와 같게) | PASS | 개발 DB 분리, 새 설치, 설치 중간 실패 뒤 재실행, 업그레이드, 켜지지 않는 릴리스의 자동 복귀, 손상된 묶음 거부, 롤백, 백업·복원 비교(표 29개 14,177행), 실제 복구 절차와 그 뒤의 백업, 빈 DB 설치. root 전용 명령(계정·소유자·systemd·nginx·ufw)은 흉내만 냈다 |
| 묶음의 Chromium으로 PDF (커밋 `9175133`) | `systemd-run --user`, 읽기 전용 폴더와 서비스 보안 제한 일부 | PASS | 생성됨. `itoc` 계정으로 실행한 것은 아님 |
| 개발 계정의 운영 DB 접속 | 예행에서 직접 접속 | PASS | `itoc_owner`·`itoc_app` 모두 거부 |
| systemd 단위 파일 | `systemd-analyze verify` | PASS | 오류 0. 실제 서비스로 실행한 것은 아님 |

### 검증하지 않은 것
| 항목 | 판정 | 이유·예정 |
|---|---|---|
| 실제 서버에 설치, 자동 시작, systemd 보안 제한 안의 PDF, 80·443 포트, ufw | NOT TESTED | `sudo`가 필요함. 설치 뒤 `sudo itoc doctor` |
| 시나리오 ⑨ 재부팅 후 자동 기동·실제 백업 복원 | NOT TESTED | 위와 같음 |
| 실제 개발 DB(`itoc` → `itoc_dev`) 분리 | NOT TESTED | 예행은 빈 DB로 함. 사용자 실행 대기 |
| Windows 브라우저 접속과 CA 인증서 설치 | NOT TESTED | 사용자 확인 필요 |
| Semgrep·Gitleaks·의존성 검사 | RETEST NEEDED | `1968ecb` 이후 코드가 바뀜 |
| OWASP ZAP, ClamAV | BLOCKED | 설치에 `sudo` 필요 |
| 부하 시험, 기능 전수 실측 | NOT TESTED | Phase 7 |

## 2026-12-16 · 커밋 1968ecb · 개발 VM 2 vCPU / RAM 3.8GB
Phase 1.5~5 일괄 검증. 환경: Ubuntu 22.04.5, Node 26.15.0, PostgreSQL 18. 모두 이 커밋에서 실행했고, 이후 커밋은 문서만 바꾼다. 화면과 수치는 예시 데이터 기준이다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷·타입·웹 빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest, 실제 PostgreSQL `itoc_test` | PASS | 201개 통과, 0 실패, 건너뜀 없음 |
| E2E | Playwright, Chromium | PASS | 15개 통과 (로그인 8개, 시나리오 ①~⑧ 7개) |
| UI 감사 | `pnpm ui:audit` | PASS | 화면·역할 조합 47개를 720회 방문, 문제 0건(20.6분). [UI_AUDIT.md](docs/UI_AUDIT.md) |

### 보안 점검 (QUALITY_GATES 3절 번호)
| # | 분야 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|---|
| 01 | SAST | Semgrep 1.189.0 (typescript, react, nodejs, security-audit, secrets, sql-injection) | PASS | 165개 파일, 0건 |
| 02 | 의존성 | `pnpm audit`, OSV-Scanner 2.7.1 | PASS | 0건. 처음에는 4건이었고 `aa9bfc3`에서 고침 |
| 03 | 비밀정보 | Gitleaks 8.30.1, 전체 이력 25커밋 + 배포 트리 | PASS | 0건 |
| 04 | DAST | OWASP ZAP | BLOCKED | 설치에 `sudo` 필요, Phase 6 |
| 05 | 악성코드 | ClamAV | BLOCKED | 설치에 `sudo` 필요, Phase 6 |
| 06 | 외부 요청 | UI 감사의 요청 수집 | PASS | 외부 출처 요청 0. CSP 검사는 nginx 구성 뒤라 NOT TESTED |
| 07·08 | 서비스 격리, 배포 트리 무결성 | | NOT TESTED | Phase 6 |
| 09 | 입력 검증 | Vitest | PASS | 잘못된 값, 깨진 JSON, 경로가 든 파일 이름, 크기 초과, CSV 수식, 검색어의 특수문자 |
| 10 | 접근 통제 | Vitest | PASS | 권한 매트릭스와 모든 라우트. 로그인 없이 열리는 API는 login·health·접수(`/api/intake/*`)뿐 |
| 11 | 행 단위 격리 | Vitest | PASS | 다른 요청의 번호·첨부, 배정받지 않은 민감 요청은 404 |
| 12 | 파일 업로드 | Vitest | PASS | 종류 위조·크기·경로 조작 거부, 거부한 파일은 남지 않음 |
| 13 | 세션·CSRF·무차별 대입 | Vitest, 응답 시간 측정 | PASS | 로그인 응답 중앙값: 있는 아이디 39.4ms, 없는 아이디 38.6ms(각 12회, 커밋 직전 같은 코드). ZAP 검사는 BLOCKED |
| 14 | 감사 로그 무결성 | Vitest | PASS | 앱 계정과 소유자 모두 수정·삭제 거부 |
| 15 | 백업·TLS | | NOT TESTED | Phase 6 |

### 검증하지 않은 것
| 항목 | 판정 | 예정 |
|---|---|---|
| Windows 브라우저에서 접속 | NOT TESTED | 사용자 확인 필요 |
| 시나리오 ⑨ 재부팅 후 자동 기동·백업 복원, HTTPS·systemd | NOT TESTED | Phase 6 |
| 시나리오 ⑩ 동시 사용자 부하 시험 | NOT TESTED | Phase 7 |
| 대화상자를 연 상태의 UI 감사, 실제 화면 낭독기 | NOT TESTED | Phase 7 |
| 기능 전수 실측 | NOT TESTED | 일부만 실측함. [FEATURE_INVENTORY.md](docs/FEATURE_INVENTORY.md), Phase 7 |

## 2026-12-16 · 커밋 63be5bd · 개발 VM 2 vCPU / RAM 3.8GB
환경: Ubuntu 22.04.5, Node 26.15.0, PostgreSQL 18.7. 이 커밋 이후의 v3 적용 커밋은 문서와 안내 문구만 바꾼다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷 | oxlint, Prettier | PASS | 경고 0 |
| 타입 검사·웹 빌드 | tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest 5.1.2, 실제 PostgreSQL `itoc_test` | PASS | 108개 통과, 0 실패, 건너뜀 없음 |
| ↳ 권한 매트릭스 | 위에 포함 | PASS | 권한 13개 × 역할 4개 = 52칸 |
| ↳ 로그인 없이 열리는 API 목록 | 위에 포함 | PASS | `POST /api/auth/login`, `GET /api/health`뿐 |
| ↳ 감사 로그 수정·삭제 거부 | 위에 포함 | PASS | DB가 거부 |
| E2E | Playwright 1.66.0, Chromium, 예시 데이터 | PASS | 9개 통과 (로그인·비밀번호 변경·장애 안내) |
| 마이그레이션 0003을 기존 DB에 적용 | `pnpm db:migrate`, 개발 DB | PASS | 사용자 206명·요청 1,347건(예시 데이터 기준) 유지, 기본값 적용 |
| 4개 역할 실제 로그인 | 개발 서버에 브라우저(Chromium)로 접속 | PASS | `emp001`·`agent01`·`lead`·`admin` 로그인, 감사 로그에 `LOGIN` 기록 |
| 개발 서버의 저장소 파일 노출 차단 | Vite `/@fs/` 경로 직접 요청 | PASS | `.env`·`.git/config`·`CLAUDE.md`·`package.json` 모두 403 |

### 검증하지 않은 것
| 항목 | 판정 | 예정 |
|---|---|---|
| Windows 브라우저에서 접속 | NOT TESTED | 사용자 확인 필요 |
| 시연 시나리오 ①~⑩ | NOT TESTED | 기능 미구현, Phase 2~7 |
| UI 감사 (폭·테마·언어 12조합, 접근성) | NOT TESTED | Phase 1.5부터 |
| 보안 도구 점검 (SAST·SCA·비밀정보·DAST·악성코드·네트워크·격리·무결성) | NOT TESTED | Phase 6 |
| 로그인 응답 시간 차이로 아이디를 추측할 수 있는지 측정 | NOT TESTED | Phase 6. 없는 아이디도 해시를 계산하도록 구현했으나 시간은 재지 않음 |
| HTTPS·systemd·재부팅 후 자동 기동·백업 복원 | NOT TESTED | Phase 6 |
| 동시 사용자 부하 시험 | NOT TESTED | Phase 7 |

## 2026-12-16 · Phase 1 종료 시점 기록 · 커밋 34fe2bd · 같은 VM
당시 실행한 결과이며 이후 코드가 바뀌었다. 현재 상태는 위 `63be5bd` 기록이 기준이다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·타입 검사·빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest | PASS | 105개 통과 |
| E2E | Playwright | PASS | 9개 통과 |

## 2026-12-16 · Phase 0 종료 시점 기록 · 커밋 7998da9 · 같은 VM
당시 `docs/PROGRESS.md`에 적은 값을 옮긴 것으로, 다시 실행하지 않았다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 단위·API 테스트 | Vitest | PASS | 13개 통과 |
| E2E 스모크 | Playwright | PASS | 2개 통과 |

## 2027-01-01 · 운영 안정성 패치 검토 (1.3.0 → 1.3.1 후보)

fix/itoc-operations-reliability의 55e30ea부터 51d7946까지 5커밋, 35파일. 아래 내용은 미발행 릴리스 노트 초안이다. 이 변경은 1.3.1이 아니라 더 고쳐서 v1.4.0으로 발행했다. 결과는 맨 위의 v1.4.0 기록을 본다.

- 조회 중 담당자가 바뀌면 권한 확인 시점과 메모가 엇갈릴 수 있었다. API에서 같은 스냅샷으로 판정하고 알림 접근을 재확인한다. LISTEN이 오류 없이 끝나도 연결을 다시 맺고 권한 재검사를 직렬화한다.
- 요청번호 OR 검색과 사용자별 알림에 인덱스 세 개를 추가했다(0015). 대장 CSV는 전체 적재 대신 고유 키 순으로 500행씩 임시 파일에 쓴다. 배치 경계의 BOM, 순서, 인용 및 수식 보호는 assets.test.ts에서 확인하는 항목이다.
- 모바일 필터는 자판을 닫고도 적용·초기화할 수 있다. 백업은 DB 스냅샷에 맞춰 첨부를 대조하고 복원 뒤 해시를 검사한다. concurrency.test.ts, events.test.ts, e2e/look.spec.ts, together.spec.ts와 deploy/check-attachments.py를 함께 검토한다.

### 기존 개발 세션 보고

**원자료 없음.** 아래 수치를 잰 기록(로그, 커밋, 컴퓨터)이 저장소에 없다. 들은 대로 옮긴 것이고 v1.4.0의 근거로 쓰지 않는다.

격리 PostgreSQL 18에서 요청 5만 건 검색 SQL 347.19 → 2.97ms, 장비 3만 건 CSV 메모리 371.4 → 140.8MiB, 결과 해시 일치. 단위 시험 416/416, Chromium E2E 53/53, 화면 감사 60개 통과(전체 75개 중 일부. 빠진 15개가 무엇인지는 적혀 있지 않다). 각 60초 동안 동시 10명은 HTTP 869건, P95 111.46ms, 30명은 2,653건, P95 86.22ms였고 실패율은 각각 0%였다.

이번 감사는 Git 변경과 시험 코드 대조까지다. 원시 측정과 통과 수는 독립 재현하지 않았다. 재검증 명령은 `pnpm test`, `pnpm test:e2e`, `pnpm ui:audit`이다. 대형 JavaScript 번들 경고가 남고 운영 장기 부하는 미검증이다.

### 배포 전 조건

기존 형식을 유지하는 결함 수정이므로 패치 번호를 제안한다. 격리 복제본에서 0015 적용 시간과 첨부 복원, 재연결·재배정 경합을 재시험한다. scripts/release/build.sh로 itoc-<버전>.tar.gz와 SHA256SUMS를 만들고 dist에서 `sha256sum -c SHA256SUMS`로 대조한다. 기존 설치 안내대로 진행하되 갱신 전에 DB와 첨부를 같은 시점으로 백업한다. 실패 시 쓰기를 중단하고 이전 패키지와 해당 백업을 함께 복원한 뒤 무결성을 확인한다.
