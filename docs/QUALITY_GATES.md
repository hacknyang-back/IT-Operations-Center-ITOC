# 품질 관문 — 검증 기록·보안·인벤토리·UI 감사·릴리스

> HackNyang 제품군(FAC·KSC·LAC) 공통 관행을 ITOC(Node/TypeScript·PostgreSQL·다중 사용자 웹서비스)에 맞게 옮긴 기준이다.
> 원칙: **점수 하나로 요약하지 않는다. 무엇을 어떤 도구로 언제 어느 커밋에서 검사했고, 무엇을 고쳤고, 무엇을 검사하지 못했는지 남긴다.** 이 기록은 인증이 아니다.

---

## 1. 판정 용어 (모든 문서·화면 공통)

| 판정 | 의미 |
|---|---|
| `PASS` | 실행했고 기준을 만족 |
| `FAIL` | 실행했고 기준 미달 (수정 전까지 릴리스 불가) |
| `ACCEPTED RISK` | 문제를 확인했으나 이유를 적고 수용 (누가·왜·언제 재검토) |
| `NOT TESTED` | 실행하지 않음 — **통과로 세지 않는다** |
| `BLOCKED` | 환경 제약으로 실행 불가 (제약 내용을 적는다) |
| `RETEST NEEDED` | 예전에 PASS였지만 그 뒤 관련 코드가 바뀌어 다시 돌리지 않음 |

모든 수치에는 **날짜(KST)·커밋 SHA(7자리)·실행 환경(VM 사양)**을 붙인다. seed 데이터로 얻은 수치는 "예시 데이터 기준"이라고 쓴다.

---

## 2. 루트 문서 형식

### PROJECT_STATUS.md (현재 상태 한 장, 덮어쓰기)
```
# 프로젝트 상태 — 2026-12-16 · 커밋 abc1234 · 버전 0.2.0-dev
## 현재 Phase: 2 (요청 흐름) — 진행 중
## 완료 / 진행 중 / 남은 일 (체크박스)
## 시연 시나리오 ①~⑩ 상태표
## 다음 세션 첫 작업
## 사람이 해야 할 일 (sudo 등)
## 알려진 문제
```

### DEV_LOG.md (개발 여정, 위에 추가)
```
## 2026-12-16 · Phase 1 데이터·인증 · 커밋 abc1234..def5678
- 한 일: …
- 막힌 점과 해결: …
- 결정: … (DECISIONS.md 링크)
- 검증: VERIFICATION.md#2026-12-16
```

### VERIFICATION.md (검증 기록, 위에 추가)
```
## 2026-12-16 · 커밋 def5678 · VM 2vCPU/6GB
| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 단위·API 테스트 | Vitest 3.x | PASS | 214개 통과, 0 실패 |
| 권한 매트릭스 | Vitest | PASS | 44칸 전부 |
| E2E 시나리오 ①② | Playwright | PASS | |
| UI 감사 | scripts/ui-audit | PASS | 12화면 × 12조합 = 144회, 0건 |
### 검증하지 않은 것
- 재부팅 후 자동 기동 (Phase 6 예정) — NOT TESTED
```

### CHANGELOG.md
Keep a Changelog 형식, SemVer. 개발 중 버전은 `0.x.0`, Phase 7에서 `1.0.0`.

### SECURITY.md
지원 버전, 취약점 신고 방법(저장소 비공개 이슈/메일), 대응 절차, `docs/SECURITY_AND_TRUST.md` 링크.

---

## 3. 보안 점검 — 공통 10개 분야 + ITOC 특화 5개

도구는 가능하면 sudo 없이 `~/.local/bin` 또는 프로젝트 안에 설치한다. sudo가 필요한 것(ClamAV, Java 등)은 `scripts/security/install-tools.sh`로 만들어 사용자에게 실행을 요청한다. 모든 검사는 `scripts/security/run-all.sh`로 재실행 가능해야 한다.

| # | 분야 | 도구 (예시) | 기준 |
|---|---|---|---|
| 01 | SAST | Semgrep(typescript, react, nodejs 규칙), eslint-plugin-security | 경고 0 또는 각 경고에 오탐/의도 판단 기록 |
| 02 | SCA (의존성) | `pnpm audit --prod`, OSV-Scanner(lockfile) | Critical·High 0 |
| 03 | 비밀정보 | Gitleaks (전체 이력 + 배포 트리, `--redact`) | 0건 |
| 04 | DAST | OWASP ZAP — 로그인 전 + **역할별 인증 스캔**(담당자·팀장·관리자)과 로그인 없는 접수 API | High 0, Medium은 판단 기록 |
| 05 | 악성코드 | ClamAV (배포 트리·첨부 저장소) | 감염 0 |
| 06 | 네트워크 | Playwright 요청 수집 + `ss`/tshark | 외부 출처 요청 0, CSP 위반 0 |
| 07 | 서비스 격리·행위 | `systemd-analyze security itoc-api`, strace(선택) | 노출 점수 기록, root 아님, 쓰기 경로 제한 |
| 08 | 무결성 | `sha256sum` SHA256SUMS | 배포 트리 불일치 0 |
| 09 | 입력 검증 | Vitest (Zod 경계, SQL/경로 조작, 대용량, 유니코드) | 전부 거부·정상 처리 |
| 10 | 접근 통제 | Vitest 권한 매트릭스 + 무인증 접근 목록 | 로그인 없이 열리는 API 목록 명시(login·health와 접수 `/api/intake/*`만. `/trust`는 정적 파일) |
| 11 | 행 단위 격리 | Vitest: 확인코드로 연 요청 A의 세션으로 요청 B의 번호·첨부 id를 추측해 접근, 배정되지 않은 담당자가 민감 요청에 접근 | 전부 404 |
| 12 | 파일 업로드 | Vitest: MIME 위조, 경로 조작 파일명, 크기 초과, 실행 파일 | 거부, 저장 경로는 uuid |
| 13 | 세션·CSRF·무차별 대입 | Vitest + ZAP | 쿠키 속성, CSRF 거부, 5회 실패 잠금, 사용자명 추측(응답 시간) 차단 |
| 14 | 감사 로그 무결성 | Vitest: 앱 계정으로 UPDATE/DELETE 시도 | DB가 거부 |
| 15 | 백업·TLS | 백업 파일 권한 600·복원 검증, sslscan/openssl로 TLS 1.2+ | PASS 또는 자체 서명 인증서 ACCEPTED RISK |

**수정 이력**: 발견한 보안 문제마다 `심각도 · 내용 · 수정 커밋 · 재검증 판정`을 남긴다.
**남은 위험**: 자체 서명 인증서, OS 패키지 업데이트 대기 등은 `ACCEPTED RISK`로 이유와 함께.

### Security & Trust 화면
- 위치: 관리 메뉴 › 보안 검증, 그리고 로그인 전 공개 페이지 `/trust` (민감 정보 없이 요약만).
- 데이터: `apps/web/public/security-trust.json` 하나(공개 파일이라 민감 정보 없음)에서 화면과 `docs/SECURITY_AND_TRUST.md`를 모두 생성.
- 표시: 검증한 커밋·날짜, 분야별 판정 집계(예: PASS 12 · ACCEPTED RISK 2 · NOT TESTED 1), 분야별 도구·버전·결과, 수정 이력, 남은 위험, 검증하지 않은 것.
- **빌드 불일치 경고**: 실행 중인 코드 커밋(`/api/health`의 `codeCommit`, 문서와 이 파일만 바뀐 커밋은 세지 않음)이 점검한 커밋과 다르면 화면 상단에 경고 배지.
- 공개 증거는 `docs/evidence/<날짜>/`에 요약만 (세션 쿠키·비밀번호·사용자 경로 제거, Gitleaks 통과 후 커밋).

---

## 4. 기능 인벤토리 (docs/FEATURE_INVENTORY.md)

모든 사용자 기능을 한 줄씩 등록하고 Phase 7에서 **전수 실측**한다.

| ID | 기능 | 역할 | 화면 경로 | API | 자동 테스트 | 실측 판정 | 날짜·커밋 | 비고 |
|---|---|---|---|---|---|---|---|---|
| F-REQ-01 | 요청 등록(첨부 포함) | 직원 | / | POST /api/intake/tickets | e2e/s01.spec.ts | PASS | 2026-12-20 · abc1234 | |

- 실측 = 실제 앱에서 직접 조작해 확인 (자동 테스트와 별도 칸).
- 결함을 찾으면 `D-번호 · 심각도 · 수정 커밋`으로 같은 문서 하단에 기록.
- 요약 줄: "기능 N개 중 M개 실측 PASS, BLOCKED k개(이유)".

---

## 5. UI 화면 감사 (scripts/ui-audit.ts, Playwright)

- 대상: 라우트 목록(`apps/web/src/routes`에서 자동 수집) × 역할별 계정.
- 조합: 폭 **1440 · 768 · 390** × **라이트 · 다크** × **한국어 · English** = 화면당 12회.
- 잡는 것: 콘솔 오류, HTTP 4xx/5xx, 가로 넘침(`scrollWidth > clientWidth`), 카드 밖 넘침, 세로로 깨진 글자(한 줄에 한 글자), 번역 키 노출(`ticket.status.` 같은 원문 키), 외부 출처 요청, 대비 부족(axe-core).
- 결과: `docs/UI_AUDIT.md`에 "N개 화면 × 12 = M회 방문, 발견 k건" + 발견 목록 + 대표 스크린샷 경로.
- Phase 1.5부터 새 화면이 생길 때마다 해당 화면만 돌리고, Phase 7에서 전수.

---

## 6. 성능 (docs/PERF.md)

- k6: 10 VU 10분(목표), 30 VU 5분(여유). 시나리오 = 접수 화면 → 요청 접수 → 내 요청 조회, 담당자 로그인 → 목록·검색 → 대시보드.
- 기준: p95 < 500ms, 오류율 < 1%. 함께 `pidstat`·`vmstat`·`df`로 CPU·RAM·디스크 실측.
- 기록: 날짜·커밋·VM 사양·데이터 규모(seed 여부)·원본 결과 파일 경로.

---

## 7. 릴리스 절차 (Phase 7, 이후 모든 버전)

1. `VERSION` 갱신, `CHANGELOG.md` 정리
2. 전체 검증: 테스트·E2E·UI 감사·보안 run-all (판정 갱신, 바뀐 것만 다시 돌렸다면 나머지는 `RETEST NEEDED`로 표기)
3. `scripts/release/build.sh` → `dist/itoc-<버전>.tar.gz` + `SHA256SUMS` (+ 파일 목록)
4. **사용자 확인 후** `git tag v<버전>` → push → `gh release create`로 tar.gz·SHA256SUMS 첨부, 릴리스 노트 = CHANGELOG 해당 절 + 검증 요약 + 검증하지 않은 것
5. 설치본 대조: `sha256sum -c SHA256SUMS`, `itoc doctor`

### deploy 스크립트
| 스크립트 | 역할 |
|---|---|
| `install.sh` | 새 설치: 사용자·디렉터리·env·DB 계정·마이그레이션·systemd·nginx·백업 타이머 |
| `upgrade.sh` | `/opt/itoc/releases/<버전>` 배치 → 백업 → 마이그레이션 → `current` 링크 전환 → 헬스체크 실패 시 자동 롤백 |
| `rollback.sh` | 이전 릴리스로 링크 복귀 (+ 필요 시 DB 백업 복원 안내) |
| `itoc doctor` | 서비스 상태, 포트, DB 접속·마이그레이션 버전, 디스크 여유, 첨부 폴더 권한, 마지막 백업 시각·크기, 인증서 만료일, 시간대, 설치 파일 SHA256 대조 → `정상 N · 경고 N · 실패 N` |
