# 개발 기록

최신이 위. 시각과 커밋은 `git log` 기준(KST).

## 2026-12-23 · 보안 점검 도구로 찾은 약점 수정, v1.1.1 · 커밋 d5310fb부터
- 한 일: 보안 점검 도구(Cloudflare security-audit-skill, 커밋 `ff8913c`)로 v1.1.0 코드 전체를 살펴봄. 나온 76건을 원인별로 묶고 코드에서 하나씩 확인해 20건(중간 2, 낮음 18)을 진짜로 판정하고 모두 고침. 고칠 때마다 실패하는 시험을 먼저 만듦
- 막힌 점과 해결: 백업 중 첨부가 올라오면 `tar`가 1로 끝나 백업 전체가 실패함 → 1은 받아들이고 묶음을 다시 읽어 확인. `명령 | grep -q`는 `pipefail` 아래에서 찾고도 실패가 될 수 있음 → 끝까지 읽게 고침(커밋 전 비밀 값 검사, 상태 확인). 매핑 변수 이름에 `_log `가 들면 시험용 nginx 설정을 만들 때 지워짐 → 이름을 바꿈
- 결정: [DECISIONS.md](docs/DECISIONS.md)의 2026-12-23 항목들. 약점마다 무엇이 문제였고 어떻게 고쳤는지는 [보안 점검 기록](docs/security/2026-12-23-cloudflare-security-audit.md)
- 검증: [VERIFICATION.md](VERIFICATION.md)의 v1.1.1 기록

## 2026-12-23 · 여러 명이 동시에 쓸 때의 결함 수정, v1.1.0 · 커밋 a56abf8부터
- 한 일: 동시 작업 시험을 먼저 만들어 결함을 재현하고 서버와 화면을 고침. 새 검토자의 독립 검토에서 나온 중요한 지적 5건과, 고친 부분만 다시 본 두 번째 검토의 작은 지적 3건 수정. 부하 시험(`scripts/perf.sh`)과 [TO_VERIFY.md](docs/TO_VERIFY.md) 추가
- 막힌 점과 해결: 겹치는 IP·서브넷 등록이 EXCLUDE 제약에서 교착(40P01) → 잠금 순서로는 막을 수 없어 다시 실행. 두 사람 시험이 로그인 횟수 제한(IP당 1분 30회)에 걸림 → 제한은 그대로 두고 시험이 로그인 세션을 다시 씀. 화면 감사를 1.0.0의 화면 개편 뒤 처음 다시 돌려 이름 첫 글자의 번역 제외 표시 누락을 찾음
- 결정: [DECISIONS.md](docs/DECISIONS.md)의 2026-12-23 항목들
- 검증: [VERIFICATION.md](VERIFICATION.md)의 v1.1.0 기록

## 2026-12-17 · v1.0.0 릴리스 준비 · 커밋 0106b7b부터
- 막힌 점과 해결: 이름에 웹에서 붙여 넣은 공백(U+00A0)이 있으면 중복 접수 확인이 빠짐(Node와 PostgreSQL의 공백 기준이 다름) → 양쪽 모두 DB에서 정리(`bec3d92`)
- 한 일: 버전 1.0.0, Apache-2.0 라이선스, README 전면 개편과 실제 화면, 학생 프로젝트 안내서, 새 서버 기준 설치 안내, 문서 사이의 모순 정리
- 결정: PDF용 Chromium이 든 설치 묶음은 공개하지 않고 소스 묶음만 올림 ([DECISIONS.md](docs/DECISIONS.md))
- 검증: [VERIFICATION.md](VERIFICATION.md)의 v1.0.0 기록

## 2026-12-17 · Shared Foundation 1.0.0 적용 · 커밋 faf9d13..ee345b0
- 한 일: 공통 틀·토큰·컴포넌트 적용, 4모드, 메뉴 어댑터(`apps/web/src/lib/nav.ts`), 4모드 E2E
- 막힌 점과 해결: Ember가 제목 위 요청번호를 숨김, 여러 줄 입력을 38px로 접음, "37시간 40분" 같은 값이 겹침 → 모두 `components-itoc.css`에서 덮어씀(공통 저장소에 알릴 내용)
- 결정: [DECISIONS.md](docs/DECISIONS.md)의 2026-12-17 항목들
- 검증: [VERIFICATION.md](VERIFICATION.md)의 `ee345b0` 기록

## 2026-12-17 · Phase 6 Security & Trust와 보안 점검 · 커밋 0f8d9bf..6392710
- 한 일: `/trust`·`/security` 화면, `/api/health`의 `codeCommit`(빌드 불일치 경고), 15개 분야 점검 실행기, 도구 설치 스크립트, 역할별 ZAP, 관리자 권한이 필요한 점검 스크립트
- 막힌 점과 해결: ZAP 요청 수 집계(`stats`가 비어 있음) → 스캔 메시지를 직접 셈. 직원 역할이 담당자 API를 때려 77%가 401 → 역할별 범위로 나눔. 속도 제한이 접수 API 요청의 87%를 막음 → 시험 서버에서만 끄는 스위치(운영에서는 서버가 시작되지 않음)
- 점검이 찾은 문제: 문자열의 NUL 문자가 12개 경로에서 500 → 400(`2c6466e`). ZAP 경보 2건은 거짓으로 판단하고 이유를 적음(코드 확인)
- 결정: [DECISIONS.md](docs/DECISIONS.md)의 2026-12-17 항목들
- 검증: [VERIFICATION.md](VERIFICATION.md)의 `6392710` 기록

## 2026-12-17 · Phase 6 계정·감사 화면과 운영 배포 · 커밋 8262cc9..8a7d27b
- 한 일: 비교 없이 통과하던 "미완료 건수" 테스트 수정, `/users`·`/audit` 화면, DB 분리와 설치·업그레이드·롤백·백업·복원 스크립트, `itoc doctor`, sudo 없는 예행
- 막힌 점과 해결: E2E를 운영 nginx 설정으로 돌리자 개발 서버에서 안 보이던 문제 2건이 드러남. 빌드 폴더 `/assets/`가 장비 화면 주소와 겹쳐 새로고침 404 → `static`으로 변경. Zod의 eval 시험이 CSP에 걸림 → `jitless`. 자동 보안 검토에서 2건(초기 비밀번호 공용, DB 소유자 비밀번호 노출) → 설치 전에 수정
- 결정: 운영 API 계정은 `itoc_app`의 구성원, CA 이름 제한, 묶음에 Chromium 포함 ([DECISIONS.md](docs/DECISIONS.md))
- 검증: [VERIFICATION.md](VERIFICATION.md)의 `8a7d27b` 기록

## 2026-12-16 · Phase 1.5~5와 일괄 검증 · 커밋 80dfc76..1968ecb
- 한 일: 디자인 시스템·한/영, 직원 간편 접수와 IT팀 화면, 장비·직원 대장, IP 대장, 대시보드·보고서. 이어서 E2E ①~⑧, 전 화면 UI 감사, 보안 도구 점검
- 막힌 점과 해결: 확인코드를 틀리면 오류 문구가 사라짐(저장 실패 뒤 자동 새로고침이 양식을 다시 만듦) → "이 브라우저에 없음"을 오류가 아닌 상태로 처리. PDF 표의 합계 행이 쪽마다 반복됨 → 표 끝에만 표시. 엑셀 패키지의 오래된 하위 의존성에 취약점 → 고친 버전으로 강제
- 결정: 직원 로그인과 이메일 제거, 요청번호 + 확인코드, 지표 조건 = 목록 검색 조건 ([DECISIONS.md](docs/DECISIONS.md))
- 검증: [VERIFICATION.md](VERIFICATION.md)의 `1968ecb` 기록

## 2026-12-16 · v3 개정 적용 · 커밋 63be5bd와 바로 다음 문서 커밋
- 한 일: 마스터 프롬프트 v3·품질 관문·브랜드 문서 도입, CLAUDE.md 병합, DESIGN v1.3, 루트 문서 세트 생성, `app_settings`와 `users.locale/theme` 마이그레이션(0003)
- 막힌 점과 해결: 패치의 `sla_hours`가 이미 있는 `sla_targets`와 겹침 → 추가하지 않음. 패치의 "v1.1"은 이미 쓴 번호 → v1.3으로 기록
- 결정: [DECISIONS.md](docs/DECISIONS.md)의 "v3 적용" 항목들
- 검증: [VERIFICATION.md](VERIFICATION.md)의 `63be5bd` 기록

## 2026-12-16 · Phase 1 데이터·인증 · 커밋 8277fa5..b865d25
- 한 일: 24개 테이블과 제약·트리거, 로그인·세션·CSRF·잠금, 라우트별 권한 강제, 샘플 데이터, 로그인·비밀번호 변경 화면, 4개 역할 E2E
- 막힌 점과 해결: PostgreSQL 오류 메시지가 한국어라 문자열 비교 테스트가 실패 → SQLSTATE로 비교. 자동 보안 검토에서 인증 문제 3건 발견 → `8535e64`에서 수정하고 경합 테스트 추가
- 결정: 라우트 `config.access` 필수, Node 내장 argon2, 로그인 실패 응답 통일, 기준 데이터는 마이그레이션 ([DECISIONS.md](docs/DECISIONS.md))
- 검증: [VERIFICATION.md](VERIFICATION.md)의 Phase 1 종료 시점 기록

## 2026-12-16 · Phase 0 뼈대 · 커밋 603f3ea..aeb4549
- 한 일: 착수 키트 커밋, 설계 검토(DESIGN v1.1), pnpm 모노레포, Fastify·React 뼈대, 헬스체크, 테스트 환경
- 막힌 점과 해결: typescript-eslint가 TypeScript 7을 지원하지 않음 → oxlint + Prettier. Vite 개발 서버가 저장소 전체 파일을 노출 → `aeb4549`에서 제한
- 결정: API는 빌드 없이 Node가 TS를 직접 실행, drizzle-orm 0.45 ([DECISIONS.md](docs/DECISIONS.md))
- 검증: [VERIFICATION.md](VERIFICATION.md)의 Phase 0 종료 시점 기록
