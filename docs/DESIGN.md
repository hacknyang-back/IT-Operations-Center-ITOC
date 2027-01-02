# IT Operations Center — 기술 설계안 (v1)

> 이 문서는 개발의 **기준 설계**다. Claude CLI는 구현 전에 이 문서를 읽고, 설계를 바꿔야 할 이유가 생기면 코드보다 이 문서를 먼저 고친 뒤(변경 이유를 `## 변경 기록`에 남김) 구현한다.

---

## 1. 목표 환경 요약

| 항목 | 값 |
|---|---|
| 서버 | Ubuntu 22.04 LTS (VMware VM) 1대, 웹+API+DB 동거 |
| 클라이언트 | Windows PC의 Edge/Chrome, 설치 없음, HTTPS 접속 |
| 사용자 | IT팀 계정: 담당자 4명, 팀장 1명, 관리자 1명 이상. 직원 약 200명은 **계정 없이** 요청을 접수·조회한다 |
| 동시 사용자 | 약 10명 (부하 시험은 10명 기준 + 30명 여유 확인) |
| 네트워크 | 사내망 전용 → **외부 CDN·외부 폰트·외부 API에 의존하지 않는다** |
| 언어·시간대 | 한국어 UI, Asia/Seoul (DB는 `timestamptz`, 표시는 KST) |

---

## 2. 기술 스택과 선택 이유

| 영역 | 선택 | 이유 |
|---|---|---|
| 런타임 | **Node.js 26 LTS** | 2026-12 기준 Active LTS. 프론트·백엔드를 TypeScript 하나로 통일해 Claude가 타입을 끝까지 추적할 수 있다. |
| 패키지/모노레포 | **pnpm workspaces** | `apps/api`, `apps/web`, `packages/shared`로 나누고 enum·Zod 스키마를 공유. (Node 25+부터 corepack 미포함 → `npm i -g pnpm`) |
| API 서버 | **Fastify 5 + Zod** (`@fastify/type-provider-zod`) | 가볍고 빠름, 스키마 기반 검증, pino 로그가 journald와 잘 맞음. NestJS는 이 규모에 과함. |
| DB | **PostgreSQL 18** (PGDG 저장소) | `inet`/`cidr`/`macaddr` 타입, 서브넷 겹침 방지 `EXCLUDE` 제약, 부분 유니크 인덱스, JSONB 감사 로그. IP 대장에 MariaDB보다 확실히 유리. |
| ORM/마이그레이션 | **Drizzle ORM + drizzle-kit** | SQL에 가까워 집계 쿼리 작성이 쉽고, `inet`/`cidr` 지원. EXCLUDE·트리거는 커스텀 SQL 마이그레이션으로 추가. |
| 인증 | 자체 계정 + **DB 세션 테이블** (랜덤 토큰, DB엔 SHA-256 해시 저장), **argon2id** 비밀번호 | 계정 비활성화 시 즉시 세션 폐기 가능. AD 연동은 `AuthProvider` 인터페이스로 확장 지점만 둔다. |
| 프론트엔드 | **React 19 + Vite + TypeScript** | SPA로 충분(SEO 불필요). 빌드 산출물을 nginx가 정적 서빙. |
| 라우팅/데이터 | **TanStack Router + TanStack Query** | 타입 안전 라우팅, 캐시. 표의 정렬·필터·페이지는 서버가 처리하므로 표 라이브러리는 쓰지 않는다. |
| UI | **HackNyang Shared Foundation 1.3.0**(토큰·컴포넌트·공통 틀, HADS 1.0.0 포함) + Tailwind(토큰 매핑). Ember·클래식·아레나·한 화면 × 라이트·다크 8모드. IT팀 화면은 공통 틀 `createShell`, 직원 화면은 상단 바만 ITOC가 그린다. 대화상자는 네이티브 `<dialog>`. 부족하면 shadcn/ui를 토큰에 연결해 추가 | 제품군 통일감, 라이트/다크·교육형 컴포넌트 기본 제공. 폰트는 Pretendard·JetBrains Mono **자체 호스팅**. |
| i18n | **react-i18next** (ko/en) | 서버 오류는 코드 + 두 언어 메시지(`packages/shared/errors.ts`). |
| 보안 점검 | Semgrep, eslint-plugin-security, pnpm audit, OSV-Scanner, Gitleaks, OWASP ZAP, ClamAV, systemd-analyze security, sslscan | 세부 기준은 `QUALITY_GATES.md` 3절. Phase 6. |
| UI 감사 | **Playwright + axe-core** | 1440/768/390 × 라이트/다크 × ko/en. Phase 1.5부터. |
| 차트 | **Recharts** | 대시보드 위젯 수준에 충분, 클릭 시 드릴다운 구현 쉬움. |
| Excel | **ExcelJS** | 다중 시트, 서식, 합계 행. |
| PDF | **Playwright(Chromium) HTML→PDF** + `fonts-noto-cjk` | 한글 표·차트가 깨지지 않는 가장 안정적인 방법. 미리보기(React)와 PDF(서버 HTML)는 같은 `buildReport` 결과를 쓴다. |
| 테스트 | **Vitest**(단위·API 통합, 실제 PostgreSQL 테스트 DB) + **Playwright**(E2E·권한) + **k6**(부하) | 시연 시나리오 10개를 그대로 E2E로 자동화. |
| 운영 | **systemd** (서비스·백업 타이머) + **nginx** (HTTPS 종단, 정적 파일, 리버스 프록시) + **ufw** | 과제 요구(재시작·로그·백업/복원)를 리눅스 표준 도구로 증명. Docker는 쓰지 않는다(평가 시 리눅스 운영 역량을 직접 보여주기 위함). |
| AI(선택) | `AiProvider` 인터페이스 + 기본값 **규칙 기반**(키워드 분류, pg_trgm 유사 요청 검색) | 사내망·비용 문제로 외부 LLM은 기본 OFF. 키가 설정될 때만 제안 표시, 담당자가 확인 후 적용. |

---

## 3. 아키텍처

```
[Windows 브라우저] ──HTTPS 443──▶ [nginx]
                                   ├─ /            → /opt/itoc/current/apps/web/dist (정적)
                                   ├─ /api/*       → 127.0.0.1:3000 (Fastify, systemd: itoc-api)
                                   └─ /files/*     → (내부 X-Accel-Redirect, 권한 확인 후에만)
                                                     │
                     [itoc-api] ── pg pool ──▶ [PostgreSQL 18: itoc]
                         │                         ▲
                         ├─ /var/lib/itoc/attachments (첨부 원본)
                         └─ Playwright Chromium (PDF 렌더)
                     [itoc-backup.timer] → pg_dump + 첨부 tar → /var/backups/itoc (14일 보관)
```

### 디렉터리 구조

```
itoc/
├─ CLAUDE.md
├─ README, CHANGELOG, DEV_LOG, PROJECT_STATUS, VERIFICATION, SECURITY (.md), VERSION
├─ docs/            DESIGN.md, MASTER_PROMPT.md, QUALITY_GATES.md, BRAND.md, DECISIONS.md,
│  │                FEATURE_INVENTORY.md, SETUP_CHECKLIST.md, OPERATIONS.md, PERF.md
│  ├─ brand/        원본 카드 + ASSETS.md
│  └─ evidence/<날짜>/  공개 가능한 검증 증거 요약
├─ apps/
│  ├─ api/          src/{modules/<도메인>, plugins, db, lib}, test/
│  └─ web/          src/{routes, features/<도메인>, components/ui, lib},
│                   src/i18n/{ko,en}/ 번역, src/styles/brand-itoc.css 인디고 덮어쓰기,
│                   public/brand/ Atlas 파생 자산, public/trust/security-trust.json
├─ packages/shared/ enums, zod 스키마, 상태 전이표, 권한 매트릭스(프론트·백 공용)
├─ packages/hacknyang-design-system/  LAC 원본 그대로 + UPSTREAM.md
├─ scripts/         ui-audit.ts, security/, release/
├─ db/              migrations/ (시드는 apps/api/src/db/seed.ts)
├─ deploy/          split-dev-db.sh, install.sh, upgrade.sh, rollback.sh, backup.sh, restore.sh,
│                   make-cert.sh, itoc(doctor), lib.sh, systemd/, nginx/itoc.conf
├─ e2e/             Playwright 시나리오 (시연 10개)
└─ perf/            k6 스크립트, 결과 원본
```

API 모듈(도메인): `auth`, `intake`(로그인 없는 직원 접수), `tickets`(요청+자체업무+작업시간+첨부), `notifications`, `employees`(직원 대장), `users`, `assets`, `network`(vlan/subnet/ip), `dashboard`, `reports`, `audit`, `ai`(선택).

---

## 4. 역할과 권한 매트릭스

역할: `AGENT`(IT 담당자), `LEAD`(IT 팀장), `ADMIN`(IT 관리자). 한 계정에 역할 하나. ADMIN은 AGENT 기능을 포함한다.
**직원은 역할이 아니다.** 직원 대장(`employees`)은 업무 정보이고 로그인 계정(`users`)은 IT팀만 가진다. 아래 "직원" 열은 로그인하지 않고 접수 화면을 쓰는 사람이다.

| 기능 | 직원 | 담당자 | 팀장 | 관리자 |
|---|---|---|---|---|
| 요청 접수 | ✅ | ✅ (전화·구두 대리 등록) | ✅ | ✅ |
| 내 요청 조회·답글·완료확인·재오픈 | ✅ (확인코드로 연 요청만) | — | — | — |
| 다른 요청 조회 | ❌(404) | ✅ (민감 요청은 배정자·팀장·관리자만. 대신 등록한 담당자는 배정되기 전까지) | ✅ | ✅ |
| 배정·상태변경·작업시간 기록 | ❌ | ✅ | ✅ | ✅ |
| 내부 메모(비공개 댓글) 열람 | ❌ | ✅ | ✅ | ✅ |
| 동료에게 묻기 | ❌ | 담당 요청에서 묻기, 자기가 주고받은 것만 보기 | 같음 + 모두 보기 | 같음 + 모두 보기 |
| 내가 쓴 말·메모·첨부 지우기 | 자기 것 | 자기 것 | 자기 것 | 자기 것 |
| 자리 배치도 보기 | ❌ | ✅ | ✅ | ✅ |
| 자리 배치도 고치기, 자동 종결 시간 정하기 | ❌ | ❌ | ❌ | ✅ |
| 자체 업무 등록 | ❌ | ✅ | ✅ | ✅ |
| 본인 확인 기록·확인코드 재발급 | ❌ | ✅ | ✅ | ✅ |
| 직원 대장 | ❌ | ✅ (조회) | ✅ (조회) | ✅ CRUD |
| 대시보드 | ❌ | ✅ (팀 현황) | ✅ | ✅ |
| 보고서 생성·다운로드 | ❌ | 본인 실적만 | ✅ | ✅ |
| 자산 대장 조회 | ❌ | ✅ (조회, 요청 연결) | ✅ (조회) | ✅ CRUD |
| IP/VLAN/서브넷 대장 | ❌ | ✅ (조회) | ✅ (조회) | ✅ CRUD |
| 사용자·권한 관리 | ❌ | ❌ | ❌ | ✅ |
| 감사 로그 | ❌ | ❌ | ✅ (조회) | ✅ (조회) |
| AI 점검 보내기·사고 신고 | ✅ (1회용 코드) | — | — | — |
| AI 보안 화면 조회 (`ai.read`) | ❌ | ✅ | ✅ | ✅ |
| 스킬 승인, 문지기 PC 토큰, 점검 결과를 장비와 잇기 (`ai.manage`) | ❌ | ❌ | ✅ | ✅ |
| 직원 안내에 나오는 IT팀 전화번호 | ❌ | ❌ | ❌ | ✅ |

> 과제안내서는 "장비/IP 대장 = 관리자 전용"이라고 하지만, 통합 시나리오에서 담당자가 노트북 IP를 조회해야 하므로 **담당자·팀장에게는 읽기 전용**, 수정은 관리자만으로 해석한다. (DECISIONS.md에 기록)

**강제 방식**
- 서버: 모든 라우트가 `config.access`(`public`/`requester`/`device`/`authenticated`/권한 이름)를 선언하고(없으면 기동 실패) 공통 훅이 검사 + 서비스 계층의 **행 단위 범위 필터** (직원은 이 브라우저에서 확인코드로 연 요청만, 담당자는 배정되지 않은 민감 요청 제외). 권한 없는 단건 조회는 존재 여부를 숨기기 위해 **404**, 역할 자체가 없는 목록·관리 API는 **403**.
- 프론트: 같은 매트릭스(`packages/shared/permissions.ts`)로 메뉴·버튼 숨김. 단, 보안 근거는 오직 서버.
- 테스트: 매트릭스의 모든 칸을 API 통합 테스트로 자동 검증 (`test/authz.matrix.test.ts`).

### 4.1 직원 접수와 확인코드

로그인이 없으므로 **사번·이름·접속 IP는 본인 인증이 아니다.** 편의를 위해 쓰되, 그것만으로 볼 수 있는 정보와 할 수 있는 일을 제한한다.

| 항목 | 설계 |
|---|---|
| 접수 항목 | 위치·부서·이름·문제 내용(필수)과 내선(선택). 직원 대장에 없어도 접수된다. 부서는 대장의 이름과 같으면(띄어쓰기·대소문자 무시) 연결하고, 없으면 적은 그대로 `requester_department_name`에 남긴다. 사번·유형·장비·첨부는 '추가 정보(선택)' |
| 직원 대장 연결 | 적은 사번의 직원, 사번이 없으면 접속 IP로 찾은 PC의 사용자. **적은 이름이 대장과 같을 때만** 연결하고, 다르면 알리지 않고 적은 이름으로 접수한다(이름 맞히기 방지). 사번 조회 응답에는 이름을 가려서(`김*원`) 부서·장비만 준다 |
| 확인코드 | 요청마다 12자(60비트). DB에는 SHA-256만 저장하고 접수 직후 한 번만 보여 준다. 잃어버리면 담당자가 재발급하며, 이전 코드와 열려 있던 브라우저는 모두 끊긴다. 코드를 전한 IT팀 사람이 그 요청을 더 볼 수 없게 되면 코드를 무효로 한다 |
| 이 브라우저에서 다시 보기 | 요청마다 서버 세션 하나 + HttpOnly·SameSite=Strict 쿠키(최근 50건). "기억하기"를 켜면 90일, 끄면 브라우저를 닫거나 2시간까지. 한 건씩 또는 모두 지울 수 있다. 요청 내용이나 코드는 브라우저 저장소에 남기지 않는다 |
| 다른 PC | 요청번호 + 확인코드. 번호만으로는 존재 여부도 알 수 없다(404 / 같은 오류 문구) |
| 중복·대량 접수 | 서버가 서명한 일회성 양식 토큰(2초 미만 제출 거부, 24시간 만료, 재전송은 접수한 화면이 만든 `retryKey`가 같을 때만 같은 요청으로 처리), 같은 사람의 30분 내 같은 내용은 확인 후에만 접수, **같은 IP + 같은 요청자** 10분 5건. IP 전체 제한은 여러 직원이 한 IP를 쓰는 환경을 고려해 느슨하게 둔다 |
| 위조 요청(CSRF) | 변경 요청은 `x-itoc-client` 헤더 필수(다른 사이트의 양식으로는 보낼 수 없음) + SameSite=Strict |
| 민감 업무 | 분류가 계정·권한(`requires_identity_check`)이면 담당자가 본인 확인 방법(대장 번호로 회신 / 대면 / 부서장 확인)을 기록해야 처리·해결로 넘어간다. 요청자가 바뀌거나, 요청을 다시 열거나, 직원을 퇴사 처리하면 다시 확인한다 |

---

## 5. 업무 상태 흐름

```
                ┌──────────── 취소(CANCELED) ◀── (NEW/ASSIGNED에서 요청자·담당자)
NEW ─배정─▶ ASSIGNED ─착수─▶ IN_PROGRESS ⇄ ON_HOLD(사유 필수)
                                  │
                                해결(조치내용 필수)
                                  ▼
                              RESOLVED ─요청자 확인 / 무응답 자동(기본 7일)─▶ CLOSED
                                  │
                         재오픈(사유 필수, reopen_count+1) ─▶ IN_PROGRESS
```
- 자체 업무(`kind=INTERNAL`)는 요청자 확인 단계 없이 `RESOLVED → CLOSED`를 담당자/팀장이 처리.
- 직원은 **확인코드로 연 요청에 한해** 취소·완료 확인·재오픈만 할 수 있다(4장의 "상태변경"은 그 외 전이). 전화로 받은 재오픈은 담당자도 처리할 수 있지만, 요청의 종결은 요청자와 시스템만 한다. 전이표는 `이전→이후`와 함께 **허용 행위자**도 정의한다.
- 재오픈하면 `resolved_at`을 NULL로 되돌린다. 다시 해결되면 새 시각을 기록한다.
- 허용 전이는 `packages/shared/ticketTransitions.ts` 한 곳에 표로 정의하고, 서버는 표에 없는 전이를 409로 거부.
- 모든 전이는 `ticket_events`에 기록 (누가·언제·이전→이후·사유).

---

## 6. DB 스키마 (PostgreSQL 18)

> 아래 DDL은 설계 기준이다. 실제 구현은 Drizzle 스키마로 작성하되, `EXCLUDE`·트리거·확장은 커스텀 SQL 마이그레이션으로 넣는다. 모든 테이블은 `created_at timestamptz not null default now()`, 수정 가능한 테이블은 `updated_at`, 동시 수정 충돌 방지용 `version int not null default 1`(낙관적 잠금)을 가진다.

### 6.1 확장과 열거형

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;   -- 서브넷 겹침 EXCLUDE
CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- 유사 요청/자산 검색
CREATE EXTENSION IF NOT EXISTS citext;       -- 대소문자 무시 로그인 ID

CREATE TYPE user_role       AS ENUM ('AGENT','LEAD','ADMIN');        -- 직원은 계정이 없다
CREATE TYPE ticket_kind     AS ENUM ('REQUEST','INTERNAL');
CREATE TYPE ticket_status   AS ENUM ('NEW','ASSIGNED','IN_PROGRESS','ON_HOLD','RESOLVED','CLOSED','CANCELED');
CREATE TYPE ticket_priority AS ENUM ('P1','P2','P3','P4');   -- 긴급/높음/보통/낮음
CREATE TYPE asset_type      AS ENUM ('DESKTOP','LAPTOP','MONITOR','PRINTER','SERVER',
                                     'SWITCH','ROUTER','AP','FIREWALL','NAC','OTHER');
CREATE TYPE asset_status    AS ENUM ('IN_USE','SPARE','REPAIR','RETIRED','LOST');
CREATE TYPE ip_status       AS ENUM ('ASSIGNED','RESERVED','DHCP_POOL','DEPRECATED');
```

### 6.2 조직·직원 대장·IT팀 계정·세션

```sql
CREATE TABLE departments (
  id          serial PRIMARY KEY,
  code        text UNIQUE NOT NULL,
  name        text NOT NULL,
  is_active   boolean NOT NULL DEFAULT true
);

CREATE TABLE locations (               -- 설치 위치 (건물/층/실)
  id serial PRIMARY KEY,
  building text NOT NULL, floor text, room text,
  UNIQUE NULLS NOT DISTINCT (building, floor, room)   -- 층·실이 NULL이어도 중복 금지
);

CREATE TABLE employees (               -- 직원 대장. 요청·장비·IP를 사람에 연결하는 업무 정보이며 로그인과 무관
  id            serial PRIMARY KEY,
  employee_no   citext UNIQUE NOT NULL,
  name          text NOT NULL,
  phone         text,                               -- 본인 확인 때 회신할 번호
  department_id int REFERENCES departments(id),
  location_id   int REFERENCES locations(id),
  is_active     boolean NOT NULL DEFAULT true,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (                   -- IT팀 로그인 계정만
  id            serial PRIMARY KEY,
  login_id      citext UNIQUE NOT NULL,
  name          text NOT NULL,
  employee_id   int UNIQUE REFERENCES employees(id),
  role          user_role NOT NULL,
  password_hash text NOT NULL,                     -- argon2id
  must_change_password boolean NOT NULL DEFAULT true,
  temporary_password_expires_at timestamptz,        -- 관리자가 준 임시 비밀번호의 기한(24시간). 본인이 바꾸면 NULL
  is_active     boolean NOT NULL DEFAULT true,
  failed_login_count int NOT NULL DEFAULT 0,
  locked_until  timestamptz,
  last_login_at timestamptz,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  id          text PRIMARY KEY,                     -- sha256(token)
  user_id     int NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  ip_address  inet, user_agent text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON sessions (user_id);

CREATE TABLE requester_sessions (      -- 로그인 없는 직원 브라우저. 확인코드로 연 요청만 기억한다
  id          text PRIMARY KEY,                     -- sha256(token)
  remember    boolean NOT NULL,                     -- true 90일, false 2시간
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE requester_session_tickets (
  session_id text   REFERENCES requester_sessions(id) ON DELETE CASCADE,
  ticket_id  bigint REFERENCES tickets(id) ON DELETE CASCADE,
  seen_at    timestamptz NOT NULL DEFAULT now(),    -- 이후의 답변·상태 변경을 "새 소식"으로 표시
  PRIMARY KEY (session_id, ticket_id)
);
```

### 6.3 요청·자체 업무 (하나의 `tickets` 테이블)

```sql
CREATE TABLE categories (               -- PC, 네트워크, SW설치, 프린터, 계정, 기타 / 자체업무: 정기점검, 백업검증, 장비교체...
  id serial PRIMARY KEY,
  kind ticket_kind NOT NULL,
  code text UNIQUE NOT NULL,
  name text NOT NULL,
  default_priority ticket_priority NOT NULL DEFAULT 'P3',
  keywords text[] NOT NULL DEFAULT '{}',   -- 규칙 기반 자동 분류용
  requires_identity_check boolean NOT NULL DEFAULT false,  -- 계정·권한: 본인 확인 기록 없이는 처리 불가
  sort_order int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true
);

CREATE TABLE sla_targets (               -- 우선순위별 목표 시간(관리자가 변경). due_at 계산의 유일한 원천
  priority ticket_priority PRIMARY KEY,
  target_minutes int NOT NULL CHECK (target_minutes > 0)
);

CREATE TABLE ticket_counters (          -- 연도별 요청번호 채번 (동시성 안전)
  year int, kind ticket_kind, last_no int NOT NULL DEFAULT 0,
  PRIMARY KEY (year, kind)
);
-- 채번: INSERT ... ON CONFLICT (year,kind) DO UPDATE SET last_no = ticket_counters.last_no + 1 RETURNING last_no
-- 형식: REQ-2026-00042 / TSK-2026-00007

CREATE TABLE tickets (
  id            bigserial PRIMARY KEY,
  ticket_no     text UNIQUE NOT NULL,
  kind          ticket_kind NOT NULL,
  title         text NOT NULL,
  description   text NOT NULL,
  category_id   int NOT NULL REFERENCES categories(id),
  priority      ticket_priority NOT NULL,
  status        ticket_status NOT NULL DEFAULT 'NEW',
  channel       ticket_channel,                          -- PORTAL / PHONE / IN_PERSON. INTERNAL이면 NULL
  requester_id  int REFERENCES employees(id),            -- 대장에서 찾지 못했으면 NULL(나중에 연결)
  requester_name text,                                   -- 접수 시점 이름. REQUEST면 필수
  requester_department_id int REFERENCES departments(id), -- 접수 시점 부서 스냅샷(보고서 정확성)
  requester_department_name text, -- 직원이 적은 부서가 대장에 없을 때만
  created_by    int REFERENCES users(id),                -- NULL = 직원이 직접 접수
  client_ip     inet,                                    -- 직접 접수한 주소(참고용)
  submission_id uuid UNIQUE,                             -- 양식 토큰 ID. 재전송해도 한 건
  access_code_hash text,                                 -- 확인코드의 SHA-256
  identity_method identity_method, identity_verified_by int REFERENCES users(id), identity_verified_at timestamptz,
  assignee_id   int REFERENCES users(id),
  is_sensitive  boolean NOT NULL DEFAULT false,
  contact_phone text, location_text text,
  due_at        timestamptz,                             -- 우선순위별 목표 시간
  scheduled_for date,                                    -- 자체 업무 예정일
  first_response_at timestamptz,
  resolved_at   timestamptz,
  closed_at     timestamptz,
  resolution_summary text,
  reopen_count  int NOT NULL DEFAULT 0,
  ai_suggestion jsonb,                                   -- 제안만 저장(확정값 아님)
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'REQUEST') = (requester_name IS NOT NULL)),  -- 그 외 채널·등록자·본인 확인 세트 검사
  CHECK (status NOT IN ('RESOLVED','CLOSED') OR resolution_summary IS NOT NULL)
);
CREATE INDEX ON tickets (status, assignee_id);
CREATE INDEX ON tickets (requester_id, created_at DESC);
CREATE INDEX ON tickets (created_at);
CREATE INDEX ON tickets (resolved_at);
CREATE INDEX tickets_search_trgm ON tickets USING gin ((title || ' ' || description) gin_trgm_ops);

CREATE TABLE ticket_comments (
  id bigserial PRIMARY KEY,
  ticket_id bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id int REFERENCES users(id),                    -- NULL = 요청자
  body text NOT NULL,
  is_internal boolean NOT NULL DEFAULT false,            -- 직원에게 비공개
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ticket_events (           -- 타임라인 + 상태/담당자/우선순위 변경 이력
  id bigserial PRIMARY KEY,
  ticket_id bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  actor_id int REFERENCES users(id),                     -- NULL이면 요청자(by_requester) 또는 시스템
  by_requester boolean NOT NULL DEFAULT false,
  type text NOT NULL,      -- CREATED, STATUS, ASSIGNEE, PRIORITY, CATEGORY, ASSET_LINK, ASSET_UNLINK, REOPEN, ATTACHMENT, REQUESTER, IDENTITY, ACCESS_CODE
  from_value text, to_value text, reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON ticket_events (ticket_id, created_at);

CREATE TABLE work_logs (                -- 실제 투입 시간 (실적 집계의 원천)
  id bigserial PRIMARY KEY,
  ticket_id bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  agent_id int NOT NULL REFERENCES users(id),
  started_at timestamptz NOT NULL,
  ended_at   timestamptz NOT NULL,
  minutes int GENERATED ALWAYS AS ((extract(epoch FROM ended_at - started_at) / 60)::int) STORED,
  activity text NOT NULL,                                -- 수행 내용
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at > started_at AND ended_at - started_at <= interval '24 hours')
);
CREATE INDEX ON work_logs (agent_id, started_at);

CREATE TABLE attachments (
  id bigserial PRIMARY KEY,
  ticket_id bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  comment_id bigint REFERENCES ticket_comments(id),
  work_log_id bigint REFERENCES work_logs(id),          -- 작업 증빙
  uploader_id int REFERENCES users(id),                  -- NULL = 요청자
  original_name text NOT NULL,
  storage_key text UNIQUE NOT NULL,                     -- uuid, 디스크 경로
  mime_type text NOT NULL, size_bytes bigint NOT NULL CHECK (size_bytes <= 20*1024*1024),
  sha256 text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ※ 마이그레이션에서는 assets 테이블 생성 이후에 만든다
CREATE TABLE ticket_assets (            -- 요청 ↔ 장비 연결 (통합 시나리오의 핵심)
  ticket_id bigint REFERENCES tickets(id) ON DELETE CASCADE,
  asset_id  int REFERENCES assets(id),
  linked_by int REFERENCES users(id),                    -- NULL = 요청자
  linked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ticket_id, asset_id)
);
```

### 6.4 자산 대장

```sql
CREATE TABLE assets (
  id            serial PRIMARY KEY,
  asset_tag     text UNIQUE NOT NULL,                   -- 자산번호, 예: NB-2024-0153
  type          asset_type NOT NULL,
  manufacturer  text NOT NULL,
  model         text NOT NULL,
  serial_no     text,
  hostname      text,
  status        asset_status NOT NULL DEFAULT 'SPARE',
  current_employee_id int REFERENCES employees(id),    -- 현재 사용자(지급 이력의 캐시)
  department_id int REFERENCES departments(id),
  location_id   int REFERENCES locations(id),
  acquired_on   date, warranty_until date, retired_on date,
  specs         jsonb NOT NULL DEFAULT '{}',            -- CPU/RAM/OS 등 유형별 가변 정보
  notes         text,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (manufacturer, serial_no)
);
CREATE INDEX assets_search_trgm ON assets USING gin ((asset_tag||' '||coalesce(hostname,'')||' '||model||' '||coalesce(serial_no,'')) gin_trgm_ops);

CREATE TABLE network_device_details (   -- 스위치·AP·방화벽·NAC 전용 추가 정보
  asset_id   int PRIMARY KEY REFERENCES assets(id) ON DELETE CASCADE,
  role       text NOT NULL,                             -- 코어/액세스/무선/경계 등
  firmware   text, rack_position text,
  manager_id int REFERENCES users(id)                   -- 관리 담당자
);  -- 관리 IP는 ip_addresses(asset_id, purpose='MGMT')로 연결

CREATE TABLE asset_assignments (        -- 지급·반납 이력
  id serial PRIMARY KEY,
  asset_id int NOT NULL REFERENCES assets(id),
  employee_id int REFERENCES employees(id),
  department_id int REFERENCES departments(id),
  location_id int REFERENCES locations(id),
  assigned_at timestamptz NOT NULL, returned_at timestamptz,
  assigned_by int NOT NULL REFERENCES users(id), returned_by int REFERENCES users(id),
  note text,
  CHECK (returned_at IS NULL OR returned_at >= assigned_at)
);
CREATE UNIQUE INDEX one_open_assignment_per_asset ON asset_assignments (asset_id) WHERE returned_at IS NULL;
```

### 6.5 네트워크·IP 대장

```sql
CREATE TABLE vlans (
  id serial PRIMARY KEY,
  vlan_no int UNIQUE NOT NULL CHECK (vlan_no BETWEEN 1 AND 4094),
  name text NOT NULL, description text
);

CREATE TABLE subnets (
  id serial PRIMARY KEY,
  cidr cidr NOT NULL UNIQUE,
  name text NOT NULL,
  vlan_id int REFERENCES vlans(id),
  gateway inet, dns_servers inet[],
  location_id int REFERENCES locations(id),
  purpose text,                                         -- 사무/서버/무선/관리망
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  EXCLUDE USING gist (cidr inet_ops WITH &&)            -- 서브넷 겹침 금지
);

CREATE TABLE ip_addresses (             -- "등록된" 주소만 저장. 미할당 수 = 서브넷 크기 - 등록 수
  id serial PRIMARY KEY,
  subnet_id int NOT NULL REFERENCES subnets(id),
  address inet NOT NULL UNIQUE,                         -- ★ 중복 할당을 DB가 차단
  status ip_status NOT NULL DEFAULT 'ASSIGNED',
  hostname text,
  mac_address macaddr,
  asset_id int REFERENCES assets(id),
  owner_employee_id int REFERENCES employees(id),       -- 사용자
  purpose text,                                          -- 'MGMT','USER','SERVER','PRINTER'...
  note text,
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (family(address) = 4 AND masklen(address) = 32)  -- IPv4 단일 주소만 (IPv6 /32 차단)
);
CREATE UNIQUE INDEX ip_mac_unique ON ip_addresses (mac_address) WHERE mac_address IS NOT NULL AND status = 'ASSIGNED';
CREATE INDEX ON ip_addresses (asset_id);
-- 트리거 ip_in_subnet: address << subnets.cidr 이고 네트워크/브로드캐스트 주소가 아닌지 검사
-- 트리거 subnet_covers_ips: subnets.cidr 변경 시 이미 등록된 IP가 새 범위를 벗어나면 거부
-- 반납(RELEASE) = ip_addresses 행 삭제(= 미할당). 이력은 ip_events.address로 계속 조회한다

CREATE TABLE ip_events (                -- 할당·반납·변경 이력
  id bigserial PRIMARY KEY,
  ip_address_id int REFERENCES ip_addresses(id) ON DELETE SET NULL,
  address inet NOT NULL,
  action text NOT NULL,                                 -- ASSIGN, RELEASE, CHANGE, RESERVE
  before jsonb, after jsonb,
  actor_id int NOT NULL REFERENCES users(id),
  ticket_id bigint REFERENCES tickets(id),              -- 요청 처리 중 변경했다면 연결
  created_at timestamptz NOT NULL DEFAULT now()
);
```

### 6.6 감사 로그·알림·보고서

```sql
CREATE TABLE audit_logs (               -- append-only
  id bigserial PRIMARY KEY,
  actor_id int, actor_role text,                        -- 계정이 사라지거나 역할 목록이 바뀌어도 기록은 그대로(FK·enum 없음)
  action text NOT NULL,                                 -- LOGIN, LOGIN_FAIL, USER_ROLE_CHANGE, ASSET_UPDATE, IP_ASSIGN, EXPORT_REPORT ...
  entity_type text, entity_id text,
  before jsonb, after jsonb,
  ip_address inet, user_agent text, request_id text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON audit_logs (entity_type, entity_id, created_at DESC);
-- UPDATE/DELETE 시 예외를 던지는 트리거 + 앱 DB 계정에서 UPDATE/DELETE 권한 회수

CREATE TABLE notifications (            -- 앱 내 알림(배정·답변·해결·지연)
  id bigserial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users(id),
  ticket_id bigint REFERENCES tickets(id),
  type text NOT NULL, message text NOT NULL,
  read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE report_exports (           -- 누가 어떤 조건으로 보고서를 뽑았는지
  id bigserial PRIMARY KEY,
  requested_by int NOT NULL REFERENCES users(id),
  params jsonb NOT NULL, format text NOT NULL CHECK (format IN ('xlsx','csv','pdf')),
  row_count int, checksum text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE maintenance_plans (        -- (확장) 정기 점검 템플릿 → 예정일에 자체 업무 자동 생성
  id serial PRIMARY KEY, title text NOT NULL, category_id int REFERENCES categories(id),
  rrule text NOT NULL, default_assignee_id int REFERENCES users(id),
  next_run_on date NOT NULL, is_active boolean NOT NULL DEFAULT true
);
```

#### 앱 설정과 사용자 환경 (마이그레이션 0003)

```sql
CREATE TABLE app_settings (            -- 항상 한 행. 행은 마이그레이션이 만든다
  id              boolean PRIMARY KEY DEFAULT true CHECK (id),
  data_mode       text NOT NULL DEFAULT 'SAMPLE' CHECK (data_mode IN ('SAMPLE','LIVE')),  -- 화면 "예시 데이터" 배지
  auto_close_days int  NOT NULL DEFAULT 7 CHECK (auto_close_days > 0),
  updated_by      int  REFERENCES users(id),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN locale text NOT NULL DEFAULT 'ko'     CHECK (locale IN ('ko','en'));
ALTER TABLE users ADD COLUMN theme  text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark'));
```
목표시간은 `sla_targets`가 유일한 원천이므로 `app_settings`에 두지 않는다. 시드를 실행하면 `data_mode`가 `SAMPLE`이 된다.

#### 대화·동료에게 묻기·자리·자동 종결 (마이그레이션 0008, 0009)

더하기만 하고 지우는 것은 없다. v1.1.1로 되돌려도 옛 코드가 그대로 돈다.

```sql
CREATE TABLE ticket_feedback (         -- 담당자가 동료에게 묻고 답을 받는다. 직원 API는 이 표를 읽지 않는다
  id bigserial PRIMARY KEY, ticket_id bigint NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  asked_by int NOT NULL REFERENCES users(id), asked_to int NOT NULL REFERENCES users(id),
  question text NOT NULL, answer text, answered_at timestamptz,   -- 둘 다 있거나 둘 다 없다
  created_at timestamptz NOT NULL DEFAULT now(), CHECK (asked_by <> asked_to)
);
CREATE TABLE ticket_reads (            -- 이 사람이 이 요청의 대화를 어디까지 보았는지
  user_id int REFERENCES users(id) ON DELETE CASCADE, ticket_id bigint REFERENCES tickets(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL, PRIMARY KEY (user_id, ticket_id)
);
CREATE TABLE seats (                   -- 구역(locations) 안의 12×10칸. 부서·장비·IP는 대장에서 읽는다
  id serial PRIMARY KEY, location_id int NOT NULL REFERENCES locations(id), label text NOT NULL,
  x int NOT NULL, y int NOT NULL,      -- 한 칸에 하나
  employee_id int UNIQUE REFERENCES employees(id),   -- 한 사람은 한 자리
  asset_id int UNIQUE REFERENCES assets(id),         -- 사람에게 지급하지 않은 장비(프린터 등)
  version int NOT NULL DEFAULT 1, UNIQUE (location_id, label), UNIQUE (location_id, x, y)
);
ALTER TABLE app_settings  ADD COLUMN auto_close_hours int NOT NULL DEFAULT 168 CHECK (auto_close_hours BETWEEN 1 AND 720);
ALTER TABLE tickets       ADD COLUMN auto_close_at timestamptz;  -- 해결한 순간 트리거가 정한다. 설정을 바꿔도 그대로다
ALTER TABLE notifications ADD COLUMN detail text;                -- 새 알림 종류. 옛 코드는 type만 읽는다
```

바뀐 것을 알리는 트리거는 커밋될 때 `pg_notify('itoc_changes', …)`로 표와 번호만 보낸다(9절).

#### AI 보안 (마이그레이션 0010~0014)

더하기만 하고 지우는 것은 없다.

| 테이블 | 내용 |
|---|---|
| `ai_check_codes` | 점검 프로그램에 넣어 주는 1회용 코드. 코드는 SHA-256만 저장한다. 발급 주소, 운영체제, 만료(15분), 쓴 시각 |
| `ai_checks` | 받은 점검 결과. 항목별 까닭과 수, 스킬의 이름과 해시, 윈도우 기본 보안의 사실(`windows` jsonb), 서버가 낸 판정, 이어진 장비와 요청 |
| `ai_skills` | 스킬 묶음의 해시와 상태(`PENDING`/`APPROVED`/`REJECTED`/`REVOKED`), 요청한 PC, 정한 사람과 시각 |
| `ai_devices` | 문지기를 단 개발자 PC. 토큰은 SHA-256만 저장한다. 마지막 연락, 거둔 시각 |
| `ai_blocks` | 문지기가 막은 기록. PC와 기록 번호(`uid`)가 같으면 한 번만 저장한다. 명령의 내용은 받지 않는다 |

`categories`에 `AI_SECURITY`(AI 보안 사고)를 더하고, `app_settings`에 직원 안내에 나올 전화번호를 둔다. 공통 규칙(항목, 까닭, 판정 계산 `judge`)은 `packages/shared/ai.ts`에 있다.

### 6.7 관계 요약 (통합 시나리오 경로)

```
employees(직원) ─requester─▶ tickets ◀─ticket_assets─▶ assets ◀─asset_id─ ip_addresses ─▶ subnets ─▶ vlans
                           │  └─assignee─▶ users(담당자)            └─asset_assignments(지급 이력)
                           ├─ work_logs (작업시간)  ─────▶ 대시보드·보고서 집계
                           ├─ ticket_events (이력)
                           └─ ticket_comments / attachments
```
요청 상세 화면에서 한 번의 API(`GET /api/tickets/:id`)로 "요청 → 노트북 → IP/VLAN"이 보여야 한다. 요청 등록 시 그 직원에게 지급된 자산(`assets.current_employee_id`)과 같은 위치의 프린터를 선택지로 자동 제시한다.

### 6.8 DB와 계정 분리

| DB | 용도 | 소유자 | 접속할 수 있는 계정 |
|---|---|---|---|
| `itoc_dev` | 개발 (`pnpm dev`) | `itoc_owner` | `itoc_owner`, `itoc_app` |
| `itoc_test` | 자동 테스트·E2E·UI 감사 | `itoc_owner` | `itoc_owner`, `itoc_app` |
| `itoc` | 운영 (`/opt/itoc`) | `itoc_prod_owner` | `itoc_prod_owner`, `itoc_prod_app`, `itoc_backup` (PUBLIC의 CONNECT 회수) |

| 계정 | 권한 | 용도 |
|---|---|---|
| `itoc_owner` / `itoc_prod_owner` | 스키마 소유 | 마이그레이션 전용 |
| `itoc_app` | SELECT/INSERT/UPDATE/DELETE (audit_logs는 SELECT/INSERT만) | 개발·테스트 API |
| `itoc_prod_app` | `itoc_app`의 구성원으로 같은 권한을 물려받음 | 운영 API |
| `itoc_backup` | `pg_read_all_data` | 백업 스크립트 |

마이그레이션은 권한을 `itoc_app`에 준다. 운영 DB에서도 그대로 실행하되 `itoc_app`은 운영 DB에 접속할 수 없고, `itoc_prod_app`이 구성원으로서 그 권한을 쓴다. 적용된 마이그레이션을 고치지 않기 위한 구조다.
`db:reset`은 `itoc_dev`·`itoc_test`만 허용하고 `itoc`는 항상 거부한다.

---|---|---|
| `itoc_owner` | 스키마 소유 | 마이그레이션 전용 |
| `itoc_app` | SELECT/INSERT/UPDATE/DELETE (audit_logs는 SELECT/INSERT만) | 런타임 API |
| `itoc_backup` | `pg_read_all_data` | 백업 스크립트 (슈퍼유저만 만들 수 있으므로 Phase 6 `deploy/` 스크립트에서 생성) |

---

## 7. 지표·집계 정의 (대시보드와 보고서가 같은 함수 사용)

| 지표 | 정의 |
|---|---|
| 접수 | 기간 내 `created_at` |
| 완료 | 기간 내 `resolved_at` (RESOLVED+CLOSED). 재오픈 후 다시 해결되면 **마지막 resolved_at** 기준 |
| 미완료(현재) | 지금 `status IN (NEW, ASSIGNED, IN_PROGRESS, ON_HOLD)` — 기간 지표와 **합산하지 않는다** |
| 지연 | 미완료이면서 `due_at < now()` |
| 경과시간(리드타임) | `resolved_at - created_at` (벽시계), 중앙값·P90 표시 |
| 첫 응답시간 | `first_response_at - created_at` |
| 실제 작업시간 | 기간 내 `work_logs.minutes` 합 (작업 시작일 기준, 담당자 귀속) |
| 재오픈율 | 기간 내 완료 중 `reopen_count > 0` 비율 |
| 반복 장애 | 같은 자산 또는 같은 카테고리+부서에서 30일 내 3건 이상 |
| 목표시간(SLA) | P1 4h, P2 8h, P3 3일, P4 5일 (`sla_targets` 테이블에서 변경 가능) |
| PC 점검 상태(현재) | 사용 중인 데스크톱·노트북마다 마지막 결과. 결과가 없으면 `아직 점검 안 함`, 30일이 넘으면 `다시 점검 필요`이고 어느 쪽도 정상으로 세지 않는다. 장비와 잇지 못한 결과는 따로 센다 |
| 문지기가 막은 수 | 기간 내 ITOC가 받은 `ai_blocks` (`received_at`). 문지기가 꺼져 있으면 오지 않는다 |
| 중복 IP 경고 | 중복은 DB가 차단하므로 대장에는 존재하지 않는다. 기간 내 **차단된 중복 등록 시도**(`audit_logs`) 건수를 표시 |

- 모든 집계는 `apps/api/src/modules/reports/metrics.ts` 하나에 SQL로 구현하고 대시보드·보고서가 공유한다.
- **합계 검증**: 보고서 생성 시 `담당자별 합계 = 전체 합계`, `유형별 합계 = 전체 합계`를 서버에서 검사하고 결과를 보고서 하단에 표시. 테스트에서 독립 쿼리로 재계산해 일치 확인.
- 대시보드의 모든 숫자는 클릭 시 해당 조건이 걸린 목록 화면으로 이동 (URL 쿼리스트링으로 필터 전달).
- **데이터 출처 표시**: 각 지표 API 응답에 `meta: { metric: '<함수명>', filters, computedAt, sourceListUrl }`를 포함하고, 화면은 ⓘ에서 정의 문장(ko/en)과 기준 시각을 보여 주며 `sourceListUrl`로 근거 목록에 이동한다.

---

## 8. 주요 화면

| 역할 | 화면 |
|---|---|
| 직원(로그인 없음) | 요청 접수 `/`(위치·부서·이름·내선·문제 내용, 나머지는 추가 정보, 같은 화면에 이 브라우저가 기억하는 요청) · 진행 조회 `/lookup`(요청번호 + 확인코드) · 요청 상세(단계 표시, 답글, 완료 확인/재오픈) |
| 담당자 | 운영 콘솔: 접수함(상태별 숫자 카드, 내 담당만·지연, 키보드 단축키), 떠 있는 대화창, 동료에게 묻기 `/feedback`, 자리 배치도 `/seats`, 요청 상세 우측 패널에 연결 자산·IP·과거 장애 이력, 작업 시간 입력, 전화·구두 요청 대리 등록, 자체 업무 등록 |
| 팀장 | 대시보드(오늘/주간 KPI, 담당자 4명 레인, 지연 목록, 유형 분포, 반복 장애, 자산·IP 요약, 중복 IP 경고) · 보고서 빌더(기간/담당자/부서/유형 → 미리보기 → xlsx/csv/pdf) |
| 관리자 | 자산 대장(필터·일괄 가져오기 CSV·지급/반납·이력 탭) · 네트워크(서브넷 트리 → IP 그리드 맵, 빈 IP 추천, 할당 폼) · 사용자/권한 · 감사 로그 · 보안 검증(Security & Trust) |
| 공개(로그인 전) | 직원 접수 화면 · IT팀 로그인 · `/trust`(Security & Trust 요약, 민감 정보 없음) |

공통: 전역 검색(요청번호·자산번호·IP·호스트명·사람 이름), 라이트/다크·한국어/English 필수, 1440/768/390 폭에서 깨지지 않을 것. 1366×768 노트북 화면에서도 표가 깨지지 않을 것.

---

## 9. API 규칙

- REST, 접두사 `/api`, JSON. 목록은 `?page&pageSize&sort&filter`, 응답 `{ items, total }`.
- 수정 요청은 `version`을 함께 보내고 불일치 시 **409 CONFLICT** (다른 사용자가 먼저 수정). 화면은 창을 열 때 본 `version`을 붙들고, 그 사이 바뀌면 저장하기 전에 알린다. 자동으로 합치지 않는다.
- 교착(40P01)·직렬화 실패(40001)는 `db.transaction`이 다시 실행한다. 잠금을 5초 넘게 기다리거나 DB 연결이 모자라면 **503 BUSY**.
- 조회한 뒤 저장하는 규칙(같은 이름의 접수 제한, 부서 이름)은 `pg_advisory_xact_lock`으로 같은 이름끼리 줄을 세운다. 권한과 확인코드는 행 잠금을 얻은 뒤 다시 확인한다.
- **바뀐 것 알리기(SSE)**: `GET /api/events`(IT팀), `GET /api/intake/events`(직원, 이 브라우저가 연 요청이 있을 때만). API 하나가 PostgreSQL `LISTEN` 연결 하나로 듣고 화면마다 나눠 준다. 신호에는 `event: change`만 있고 내용은 없다. 화면은 권한을 검사하는 API로 다시 읽는다. 내부 메모와 동료에게 묻기는 직원 화면에 신호도 보내지 않는다. 로그아웃, 역할 변경, 사용 중지, 확인코드 재발급이면 곧바로 끊고, 25초마다 로그인이 그대로인지 다시 본다. 한도는 IT팀 100개(한 로그인에 6개), 직원 150개(브라우저 하나에 20개), nginx는 주소 하나에 60개. 넘거나 끊기면 화면이 예전처럼 정해진 간격으로 묻는다.
- **문지기 API** `/api/ai-guard/*`(`config.access: 'device'`): PC마다 다른 토큰을 `Authorization: Bearer`로 받는다. 승인 목록 받기, 막은 기록 보내기, 승인 요청의 셋뿐이고 로그인 쿠키로는 열리지 않는다. 거꾸로 이 토큰으로는 다른 API가 열리지 않는다. PC에 명령을 내리는 API는 없다.
- 오류 형식: `{ error: { code, message, details? } }`. 서버의 message는 한국어이고, 화면은 같은 표(`packages/shared/errors.ts`)에서 코드로 현재 언어 문구를 고른다.
- `GET /api/health` 응답에 `version`, `commit`, `dataMode` 포함(Security & Trust 빌드 불일치 경고, 예시 데이터 배지용).
- 로그인 없이 열리는 API는 `POST /api/auth/login`, `GET /api/health`와 직원 접수 `/api/intake/*`(`config.access: 'requester'`)뿐이다. Security & Trust는 API가 아니라 정적 파일 `/security-trust.json`이다(아래 Security & Trust 항목). 접수 API 중 요청 내용을 주는 것은 확인코드로 연 세션이 있어야 하며, 없으면 404다. `authz.matrix.test.ts`가 이 목록을 고정한다. 로그아웃과 `GET /api/auth/me`(세션 조회)는 로그인이 필요하며 세션이 없으면 401이다.
- **Security & Trust**: 점검 결과는 `apps/web/public/security-trust.json` 한 파일이고(`packages/shared/trust.ts`의 Zod 스키마), 이 파일에서 `/security`(팀장·관리자, 근거 전체), `/trust`(로그인 전, 분야별 판정 요약), `docs/SECURITY_AND_TRUST.md`를 만든다. 파일은 로그인 없이 받을 수 있고 저장소도 공개이므로 IP·호스트 이름·경로·비밀 값을 넣지 않는다. `/security`를 `audit.read` 권한으로 둔 것은 메뉴를 누구에게 보일지의 문제이고 비밀을 지키는 장치가 아니다. `/api/health`의 `codeCommit`(문서·점검 결과를 뺀 코드의 마지막 커밋, `scripts/code-commit.sh`)이 파일의 `codeCommit`과 다르면 화면 위에 빌드 불일치 경고를 보인다.
- 상태 변경은 전용 엔드포인트: `POST /api/tickets/:id/transitions { to, reason, version }`.
- 첨부 다운로드는 `GET /api/attachments/:id` → 권한 확인 후 API가 직접 스트리밍한다(개발·운영 동일).
- 보안: 세션 쿠키 `HttpOnly; Secure; SameSite=Strict`(`Secure`는 개발용 HTTP 접속에서만 환경변수로 끄고 운영은 항상 켠다), 변경 요청은 CSRF 토큰 헤더, 로그인 5회 실패 시 10분 잠금(잠금·없는 ID·비활성은 같은 401 응답), 세션 12시간 절대 만료, `@fastify/rate-limit`, 보안 헤더(CSP 등)는 nginx, 업로드 MIME 허용목록 + 크기 제한.
- 사용 한도: 첨부는 한 번에 4개씩 처리하고 30개까지 기다린다(넘으면 503). 디스크 여유가 3GB보다 적으면 507. 직원이 올리는 첨부는 24시간에 주소 하나당 400MB, 모두 1GB(429). 답글은 요청 하나에 500개, 직원은 100개(409). nginx는 주소 하나에 1초 50건(몰림 500건), 동시 접속 100개, 동시 첨부 20개(429), 본문은 첨부 25MB·그 밖 5MB(413)까지 받는다.
- 서버 로그에는 DB 오류의 SQL 문장·SQLSTATE·제약 이름·호출 위치만 남기고 값은 남기지 않는다(`lib/logger.ts`).

---

## 10. 운영 설계

| 항목 | 내용 |
|---|---|
| 배치 경로 | `/opt/itoc/releases/<git-sha>` + `/opt/itoc/current`·`previous` 심볼릭 링크. root 소유라 서비스 계정이 코드를 바꿀 수 없다 |
| 설정 | `/etc/itoc/itoc.env`(API), `admin.env`(마이그레이션·계정마다 다른 최초 비밀번호), `backup.env`. 모두 root 600 |
| 데이터 | 첨부 `/var/lib/itoc/attachments`, 백업 `/var/backups/itoc` |
| 서비스 | `itoc-api.service` (User=itoc, 127.0.0.1:3000, `Restart=on-failure`, `After=postgresql.service`). 보안 옵션은 `itoc-.service.d/sandbox.conf` 한 곳. 개발 API는 3001 |
| 로그 | `journalctl -u itoc-api -f`, nginx `/var/log/nginx/itoc_*.log` |
| HTTPS | `deploy/make-cert.sh`로 사내 CA(사설 IP 대역과 서버 이름으로 제한) + 서버 인증서 생성, CA를 Windows "신뢰할 수 있는 루트"에 설치하는 방법은 `docs/OPERATIONS.md` |
| 백업 | `itoc-backup.timer` 매일 02:00: `pg_dump -Fc` + 첨부 tar.zst + 같은 스냅샷의 표별 행 수 + sha256 + 14일 보관. 첨부가 DB와 다르면 DB와 나머지를 `incomplete-<시각>`에 남기고 실패로 끝난다 |
| 복원 시험 | `restore.sh latest itoc_restore_check` → 행 수·첨부 비교. `itoc_restore_*`가 아닌 DB에는 쓰지 않는다. 실제 복구용이면 로그인을 모두 끊고, 지금 꺼진 계정과 지금의 확인코드를 옮긴다 |
| 헬스체크 | `GET /api/health` (DB 연결·버전·커밋). 공개 API라 디스크 여유·백업 시각은 `itoc doctor`에서만 보여 준다 |
| 업그레이드·롤백 | `deploy/upgrade.sh`(백업 → 마이그레이션 → 링크 전환 → 실패 시 자동 롤백), `deploy/rollback.sh` |
| 점검 | `itoc doctor` (점검 항목은 `QUALITY_GATES.md` 7절) |
| 릴리스 | `scripts/release/build.sh` → `dist/itoc-<버전>.tar.gz` + `SHA256SUMS` (운영 의존성과 PDF용 Chromium 포함, 설치할 때 인터넷이 필요 없다) |

---

## 11. 테스트 전략

| 층 | 도구 | 범위 |
|---|---|---|
| 단위 | Vitest | 상태 전이표, 지표 계산, IP/CIDR 유틸, 권한 매트릭스 |
| API 통합 | Vitest + 실제 PostgreSQL(`itoc_test`) | 모든 엔드포인트 정상/권한/검증 실패, 동시 수정 409, 요청번호 동시 채번, 중복 IP |
| E2E | Playwright | 과제안내서 **필수 시연 시나리오 10개**를 1:1로 자동화 |
| 부하 | k6 | 10 VU 10분, 30 VU 5분. 목표 p95 < 500ms, 오류율 < 1%. CPU·RAM·디스크는 `pidstat`·`vmstat`로 실측 |
| 운영 | 쉘 스크립트 | 재부팅 후 자동 기동, 백업→복원→행 수 비교 |

결과는 `VERIFICATION.md`에 **실측값과 원본 로그 경로**를 함께 남긴다. 예시 데이터로 얻은 숫자와 실측 숫자를 명확히 구분한다.

---

## 12. 샘플 데이터 (seed)

- 부서 10개, 직원 대장 206명(직원 200 + IT팀 6), 로그인 계정 6개: IT 담당자 4명(A: PC·계정, B: 네트워크·VPN, C: 서버·백업, D: 소프트웨어), 팀장 1, 관리자 1
- 자산 약 260대(데스크톱·노트북·모니터·프린터·서버·스위치·AP·방화벽·NAC), VLAN 5개, 서브넷 6개, 등록 IP 약 300개
- 최근 90일 요청 약 1,200건 + 자체 업무 약 150건, 작업 로그·재오픈·지연 포함
- 고정 시드(`SEED=42`)로 재현 가능. 시연용 계정은 README에 명시(비밀번호는 저장소에 적지 않고 `.env`의 `SEED_PASSWORD`).
- 분류(`categories`)와 목표시간(`sla_targets`)은 샘플이 아니라 기준 데이터이므로 마이그레이션에 포함한다.

---

## 변경 기록

- v2.1 (2026-12-28): AI 보안(직원 PC 점검, 문지기 토큰 `device`, 스킬 승인, 대표용 보고서). 마이그레이션 0010~0014는 더하기만 한다
- v2.0 (2026-12-24): 대화창·동료에게 묻기·자리 배치도·실시간 알림(SSE)·자동 종결 시간 설정, 공통 디자인 1.3.0. 마이그레이션 0008·0009는 더하기만 한다. 기능별 까닭은 `docs/CONVENIENCE.md`- v1.9 (2026-12-23): 보안 점검 결과 반영(v1.1.1). 요청마다 다른 직원 세션, 임시 비밀번호 기한, 첨부·답글·nginx 한도, 확인코드 무효화, 복원 규칙. 마이그레이션 0007은 빈 칸(NULL 허용) 하나만 추가
- v1.8 (2026-12-23): 여러 명이 동시에 쓸 때의 규칙(다시 실행, 503 BUSY, 줄 세우기, 저장 전 알림) 추가. DB 구조는 바뀌지 않음
- v1.7 (2026-12-17): HackNyang Shared Foundation 1.0.0 적용, 화면 4모드(사용자 지시). 레이아웃 선택은 브라우저에만 저장해 DB·API는 바뀌지 않음
- v1.6 (2026-12-17): 직원 접수를 위치·부서·이름·내선·문제 내용 5개 항목으로 확정(사용자 지시). 사번은 선택. 마이그레이션 0006은 빈 칸(NULL 허용) 하나만 추가
- v1.5 (2026-12-16): **직원 간편 접수 + IT팀 전용 관리**로 확정(사용자 지시) — `employees`/`users` 분리, 직원 로그인 폐지, 4.1절 확인코드·세션·중복 방지·본인 확인, 표 라이브러리 제외. 마이그레이션 0004·0005는 기존 데이터를 보존하며 옮긴다
- v1.4 (2026-12-16): Phase 1.5 반영 — shadcn 컴포넌트 제거, 공용 오류 표, `PATCH /api/auth/me`(언어·테마)
- v1.3 (2026-12-16): HackNyang Design System·브랜드·i18n·데이터 출처·Security & Trust 반영(v3 패치 적용. 패치 문서의 "v1.1"은 이미 쓴 번호라 v1.3으로 기록). `app_settings`, `users.locale/theme` 추가
- v1.2 (2026-12-16): Phase 1 구현 반영 — 라우트 `config.access` 강제, 기준 데이터 마이그레이션 포함, 시드 위치·비밀번호, 로그인 실패 응답 통일, `vlans`·`maintenance_plans`에 `version` 추가
- v1 (2026-12-16): 최초 작성
- v1.1 (2026-12-16): 구현 전 검토 반영 — `ticket_events.actor_id` NULL 허용, `sla_targets` 추가, IPv4 전용 CHECK, `locations` NULL 중복 차단, 서브넷 변경 트리거, IP 반납·재오픈·중복 IP 경고·개발 환경 동작 정의 (이유는 DECISIONS.md)
