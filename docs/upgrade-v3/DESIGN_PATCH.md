# DESIGN.md v1 → v1.1 패치 내용

`docs/DESIGN.md`에 아래 변경을 반영하고 `## 변경 기록`에 "v1.1 (2026-12-16): HackNyang Design System·브랜드·i18n·데이터 출처·Security & Trust 반영"을 추가한다. 이미 구현된 Phase 0·1 코드와 충돌하는 부분이 있으면 코드 현실을 우선하고 차이를 DECISIONS.md에 적는다.

## 1. 2절 기술 스택 표
- **UI** 행을 교체: `HackNyang Design System 1.0.0 (LAC 원본 패키지) + Tailwind(토큰 매핑) + 필요 시 shadcn/ui(토큰 참조)` — 이유: 제품군 통일감, 라이트/다크·교육형 컴포넌트 기본 제공.
- **i18n** 행 추가: `react-i18next`, ko/en, 서버 오류는 코드 + 두 언어 메시지.
- **보안 점검** 행 추가: Semgrep, eslint-plugin-security, pnpm audit, OSV-Scanner, Gitleaks, OWASP ZAP, ClamAV, systemd-analyze security, sslscan (세부는 QUALITY_GATES.md).
- **UI 감사** 행 추가: Playwright + axe-core, 1440/768/390 × 라이트/다크 × ko/en.

## 2. 3절 디렉터리 구조에 추가
```
packages/hacknyang-design-system/   LAC 원본 그대로 + UPSTREAM.md
apps/web/src/i18n/{ko,en}/          번역
apps/web/src/styles/brand-itoc.css  인디고 브랜드 덮어쓰기
apps/web/public/brand/              Atlas 파생 자산
apps/web/public/trust/security-trust.json
docs/brand/                         원본 카드 + ASSETS.md
docs/evidence/<날짜>/               공개 가능한 검증 증거 요약
scripts/ui-audit.ts, scripts/security/, scripts/release/
루트: README, CHANGELOG, DEV_LOG, PROJECT_STATUS, VERIFICATION, SECURITY, VERSION
```

## 3. 6절 스키마에 추가
```sql
CREATE TABLE app_settings (            -- 단일 행 설정
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  data_mode text NOT NULL DEFAULT 'SAMPLE' CHECK (data_mode IN ('SAMPLE','LIVE')),  -- 화면 "예시 데이터" 배지
  sla_hours jsonb NOT NULL DEFAULT '{"P1":4,"P2":8,"P3":72,"P4":120}',
  auto_close_days int NOT NULL DEFAULT 7,
  updated_by int REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN locale text NOT NULL DEFAULT 'ko' CHECK (locale IN ('ko','en'));
ALTER TABLE users ADD COLUMN theme  text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark'));
```

## 4. 7절 지표 정의 아래에 추가
**데이터 출처 표시**: 각 지표 API 응답에 `meta: { metric: '<함수명>', filters, computedAt, sourceListUrl }`를 포함하고, 화면은 ⓘ에서 정의 문장(ko/en)과 기준 시각을 보여 주며 `sourceListUrl`로 근거 목록에 이동한다.

## 5. 8절 주요 화면
- "다크모드 불필요" 문장을 삭제하고 "라이트/다크·한국어/English 필수, 1440/768/390 폭에서 깨지지 않을 것"으로 교체.
- 관리자 화면에 **보안 검증(Security & Trust)** 추가, 로그인 전 공개 `/trust` 추가.

## 6. 9절 API 규칙에 추가
- `GET /api/health` 응답에 `version`, `commit`, `dataMode` 포함 (Security & Trust 빌드 불일치 경고용).
- 로그인 없이 열리는 API는 `login`, `logout`, `session`, `health`, `trust` 뿐이며 접근 통제 테스트가 이 목록을 고정한다.

## 7. 10절 운영 설계에 추가
- `deploy/upgrade.sh`, `deploy/rollback.sh`, `itoc doctor`(점검 항목은 QUALITY_GATES.md 7절), 릴리스 tar.gz + SHA256SUMS.
