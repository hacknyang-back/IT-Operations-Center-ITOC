# 설계 결정 기록

형식: `날짜 | 결정 | 이유 | 대안`

- 2026-12-16 | 장비·IP 대장은 담당자·팀장에게 읽기 전용, 수정은 관리자만 | 통합 시나리오에서 담당자가 노트북 IP를 조회해야 함. 과제안내서의 "관리자 전용"은 수정 권한으로 해석 | 담당자 완전 차단(시나리오 불가)
- 2026-12-16 | 요청과 자체 업무를 `tickets` 한 테이블(kind)로 관리 | 실적·보고서 집계를 한 경로로 통일 | 테이블 분리(집계 쿼리 중복)
- 2026-12-16 | IP 대장은 등록된 주소만 저장, 미할당 수는 서브넷 크기에서 계산 | /16 같은 큰 대역에서도 행 폭증 없음 | 모든 주소 사전 생성
- 2026-12-16 | Docker 미사용, systemd·nginx 직접 구성 | 과제 평가의 Linux 운영 역량을 직접 증명 | Docker Compose
- 2026-12-16 | `ticket_events.actor_id` NULL 허용 (NULL = 시스템) | 7일 무응답 자동 종결에는 행위자가 없음 | 가짜 시스템 사용자 계정 생성(직원 수·로그인 집계 오염)
- 2026-12-16 | `sla_targets` 테이블 추가 | 목표시간을 "변경 가능"이라 정의했지만 저장할 곳이 없었음 | 코드 상수(변경하려면 재배포)
- 2026-12-16 | IP 대장은 IPv4 전용, `family(address)=4` 검사 추가 | `masklen=32`만으로는 IPv6 `/32`가 통과 | IPv6 지원(요구사항에 없음)
- 2026-12-16 | `locations`에 `UNIQUE NULLS NOT DISTINCT` | 층·실이 NULL이면 같은 위치가 여러 번 등록됨 | NOT NULL + 빈 문자열
- 2026-12-16 | 서브넷 CIDR 변경 시 등록 IP 범위 재검사 트리거 | IP 쪽 트리거만으로는 서브넷을 줄일 때 범위 밖 IP가 남음 | CIDR 수정 금지
- 2026-12-16 | IP 반납 = `ip_addresses` 행 삭제, 이력은 `ip_events` | "등록된 주소만 저장" 원칙과 일치, 미할당 수 계산이 단순 | FREE 상태 추가
- 2026-12-16 | 대시보드 "중복 IP 경고" = 차단된 중복 등록 시도 건수 | DB가 중복을 막아 대장 내 중복은 항상 0 | 항상 0인 위젯
- 2026-12-16 | 재오픈 시 `resolved_at`을 NULL로 초기화 | 처리 중인 건이 완료 실적에 남는 것을 방지 | 최초 완료 시각 유지
- 2026-12-16 | TypeScript 7 + oxlint + Prettier | typescript-eslint 8.76은 TS `<6.1.0`만 지원. oxlint 하나로 `any` 금지·React hooks 규칙 확보 | ESLint + TS 6.0
- 2026-12-16 | API는 빌드 없이 Node 26이 TS를 직접 실행 | 번들러·dist·소스맵 제거. `erasableSyntaxOnly`로 실행 불가 문법을 타입 검사에서 차단 | tsup/tsc 빌드
- 2026-12-16 | `@fastify/type-provider-zod` 사용 | Fastify 조직의 공식 패키지 | `fastify-type-provider-zod`(개인 저장소 패키지)
- 2026-12-16 | drizzle-orm 0.45(stable) + `pg` | 1.0은 아직 rc | 1.0 rc
- 2026-12-16 | `db:reset`은 localhost의 `itoc`/`itoc_test`만 허용, `/opt/itoc/current`가 있으면 `itoc` 초기화 거부 | 개발·운영이 같은 VM과 DB 이름을 써서 실수로 운영 데이터를 지울 수 있음 | NODE_ENV만 확인(개발 셸에서는 설정되지 않아 무력)
- 2026-12-16 | 라우트마다 `config.access` 선언을 강제(없으면 기동 실패), `requireRole` 대체 | 권한 검사를 빠뜨린 라우트가 배포될 수 없고, 매트릭스 테스트가 전 라우트를 자동 순회 | 라우트별 preHandler(누락을 테스트로만 발견)
- 2026-12-16 | argon2id는 Node 내장 `crypto.argon2`(19MiB, 2회) | 네이티브 모듈 빌드 불필요 | `argon2`/`@node-rs/argon2` 패키지
- 2026-12-16 | 로그인 실패는 원인(오답·없는 ID·비활성·잠금)과 무관하게 같은 401, 잠금 규칙은 문구에 항상 안내 | 구분하면 계정 존재 여부나 잠금 중 정답 여부가 노출됨 | 잠금만 423으로 구분
- 2026-12-16 | CSRF 토큰 = 세션 토큰의 HMAC, Phase 6에서 Phase 1로 앞당김 | 별도 저장 불필요, 이후 화면을 다시 고치지 않음 | `@fastify/csrf-protection`
- 2026-12-16 | 분류·SLA 목표는 마이그레이션, 조직·자산·요청은 시드 | 샘플 데이터 없는 운영 설치에서도 요청 등록이 가능해야 함 | 모두 시드
- 2026-12-16 | 시드는 업무 흐름을 시간순으로 시뮬레이션 | 이력·작업시간·상태·보고서 집계가 서로 모순되지 않음 | 테이블별 무작위 값
- 2026-12-16 | 시드 비밀번호는 `.env`의 `SEED_PASSWORD` | 저장소가 공개이고 개발 서버가 사내망에 열려 있음 | 문서에 고정 비밀번호
- 2026-12-16 | v3 적용: HackNyang Design System·Atlas 브랜드·i18n은 Phase 1.5에서 도입 | 화면이 로그인뿐일 때 바꿔야 이후 화면을 다시 만들지 않음 | Phase 7에서 일괄 적용
- 2026-12-16 | v3 적용: 루트 문서 세트 도입, `docs/PROGRESS.md` → `PROJECT_STATUS.md`, `docs/TEST_REPORT.md`(미작성) → `VERIFICATION.md` | 검증한 것과 안 한 것을 날짜·커밋과 함께 남김 | 진행 문서 하나에 모두 기록
- 2026-12-16 | `app_settings.sla_hours`(v3 패치)는 추가하지 않음 | 같은 값이 이미 `sla_targets`에 있어 원천이 둘이 됨. 패치도 충돌 시 구현된 코드를 우선하라고 명시 | 두 곳에 저장 / `sla_targets` 제거(적용된 마이그레이션과 시드 수정 필요)
- 2026-12-16 | 로그인 없이 열리는 API는 login·health뿐(Phase 6에 trust 추가). v3 패치 목록의 logout·session은 로그인 필요로 유지 | 세션이 없으면 줄 정보도, 끝낼 세션도 없음. QUALITY_GATES 3절 10번(login·health·trust만)과 일치 | logout·session 공개
- 2026-12-16 | (권장, **미확정**) 운영 배치 시 DB를 `itoc_dev`/`itoc`/`itoc_test`로 분리 | 개발과 운영이 같은 VM·같은 DB 이름을 써서 실수로 운영 데이터를 지울 위험 | 현재 구조 유지 + `db:reset` 거부 장치. Phase 6 전에 사용자가 결정
