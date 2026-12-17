<p align="center">
  <img src="docs/brand/hacknyang-itoc-atlas.png" alt="HackNyang ITOC · Atlas — IT 요청·처리, 자산·IP 관리, 운영 대시보드·보고서" width="640">
</p>

# HackNyang ITOC · Atlas

직원 200명 회사의 IT팀이 쓰는 사내 IT 요청·업무·자산·IP 통합 운영 시스템. 직원은 로그인 없이 요청을 접수하고, IT팀만 로그인해 관리한다.

> **개발 중 (`0.1.0-dev`)** — 요청 접수·처리, 자산·IP 대장, 대시보드·보고서, 계정 관리까지 동작한다. 운영 설치는 예행만 마쳤고 보안 화면은 아직 없다. 현재 상태는 [PROJECT_STATUS.md](PROJECT_STATUS.md).

## 주요 기능

| 기능 | 상태 |
|---|---|
| IT팀 로그인, 3개 역할, 서버 권한 검사, 로그인 감사 기록 | 동작 |
| 디자인 시스템, 한국어/English, 라이트/다크 | 동작 |
| 직원 간편 접수(로그인 없음, 요청번호 + 확인코드), 배정·처리, 자체 업무·작업시간 | 동작 |
| PC·장비 대장 | 동작 |
| IP·VLAN·서브넷 대장 (대장에 등록된 데이터 기준이며 실제 네트워크를 탐지하지 않음) | 동작 |
| 대시보드, Excel·CSV·PDF 보고서 | 동작 |
| 계정 관리, 감사 로그 조회 | 동작 |
| 운영 설치·업그레이드·백업 스크립트 | 예행 통과, 실제 서버 설치 전 |
| Security & Trust (`/trust`, `/security`), 보안 점검 실행기 | 동작 |

| 직원 접수 | 대시보드 |
|---|---|
| ![직원 접수 화면](docs/images/portal.png) | ![대시보드](docs/images/dashboard.png) |
| 요청 상세 | IP 대장 |
| ![요청 상세 화면](docs/images/ticket.png) | ![IP 대장의 주소 맵](docs/images/network.png) |

화면의 사람·장비·수치는 모두 예시 데이터다.

## 검증 기록 요약

2026-12-17 · 코드 커밋 `6392710` · 개발 VM(2 vCPU / RAM 3.8GB, Ubuntu 22.04)

| 항목 | 판정 | 결과 |
|---|---|---|
| 단위·API 테스트 (Vitest) | PASS | 221개 통과 |
| E2E (Playwright) | PASS | 20개 통과 (로그인, 시연 시나리오 ①~⑧, 계정·감사 로그, Security & Trust). 운영 nginx 설정(HTTPS·CSP) 위에서 실행 |
| UI 감사 | PASS | 화면·역할 조합 57개를 876회 방문, 문제 0건 |
| 배포 예행 (설치·업그레이드·롤백·백업·복원) | PASS | 임시 환경에서 실행. 실제 서버 설치는 NOT TESTED |
| Semgrep, Gitleaks, pnpm audit, OSV-Scanner | PASS | 0건 |
| OWASP ZAP (4개 역할, 시험 서버) | PASS | 요청 81,932건, 서버 오류 0건 (점검 중 NUL 문자 500 오류 12곳을 찾아 고침) |
| ClamAV | PASS(설치 묶음) / NOT TESTED(운영 첨부 파일) | 첨부 파일은 관리자 권한 필요 |
| 재부팅 후 기동 | PASS (사용자 보고) | `itoc doctor` 27·0·0. 직접 확인한 것은 아님 |
| 부하 시험 | NOT TESTED | Phase 7 |

전체 기록과 검증하지 않은 것: [VERIFICATION.md](VERIFICATION.md)

## Security & Trust

15개 분야의 점검 결과는 [docs/SECURITY_AND_TRUST.md](docs/SECURITY_AND_TRUST.md)와 화면 `/trust`·`/security`에 있다. 코드 `6392710` 기준 세부 검사 22개 중 PASS 18, 운영 첨부 파일 악성코드 검사와 백업 복원 비교는 관리자 권한이 필요해 NOT TESTED, 운영에 설치된 코드의 포트·파일 검사는 업그레이드 뒤 다시 해야 함(RETEST NEEDED). 직접 실행한 자동 점검이며 외부 기관의 인증이나 모의해킹이 아니다. 취약점 신고와 지금까지 고친 문제는 [SECURITY.md](SECURITY.md).

## 빠른 시작 (개발)

Ubuntu 22.04 기준. 설치가 처음이면 [docs/SETUP_CHECKLIST.md](docs/SETUP_CHECKLIST.md)를 먼저 따른다.

```bash
./scripts/check-env.sh   # 환경 점검
pnpm install
# .env 준비: .env.example 참고 (SEED_PASSWORD 포함)
pnpm db:reset            # 개발 DB 초기화 + 마이그레이션 + 샘플 데이터 (기존 데이터는 지워진다)
pnpm dev                 # http://<VM-IP>:5173
```

### 시연 계정 (샘플 데이터)

| 아이디 | 역할 |
|---|---|
| `agent01` | IT 담당자 |
| `lead` | IT 팀장 |
| `admin` | IT 관리자 |

직원은 계정이 없다. `http://<VM-IP>:5173`에서 위치·부서·이름·문제 내용만 적어 바로 접수한다(내선과 사번은 선택, 샘플 사번 예: `E012`). 비밀번호는 저장소에 적지 않는다. 각자 `.env`의 `SEED_PASSWORD`에 정한 값이다.

### Claude CLI로 이어서 개발하기

`cd ~/itoc && claude`를 실행하고 다음을 입력한다.

```
PROJECT_STATUS.md를 읽고 다음 작업부터 이어서 진행해. 새 Phase라면 계획부터 세워.
```

## 문서

| 문서 | 내용 |
|---|---|
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | 현재 Phase, 남은 일, 로드맵 |
| [CHANGELOG.md](CHANGELOG.md) · [DEV_LOG.md](DEV_LOG.md) | 변경 사항 · 개발 과정 |
| [docs/FEATURE_INVENTORY.md](docs/FEATURE_INVENTORY.md) | 구현된 기능과 실측 결과 |
| [docs/MASTER_PROMPT.md](docs/MASTER_PROMPT.md) · [docs/DESIGN.md](docs/DESIGN.md) | 요구사항 · 설계 |
| [docs/QUALITY_GATES.md](docs/QUALITY_GATES.md) · [docs/BRAND.md](docs/BRAND.md) | 품질 기준 · 브랜드 |
| [docs/DECISIONS.md](docs/DECISIONS.md) | 설계 결정과 이유 |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | 운영 설치·업그레이드·백업·복원·장애 대응 |
