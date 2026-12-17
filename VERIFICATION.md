# 검증 기록

최신이 위. 판정 용어는 [docs/QUALITY_GATES.md](docs/QUALITY_GATES.md) 1절을 따른다. 실행하지 않은 검사는 통과로 세지 않는다. 이 기록은 인증이 아니다.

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
