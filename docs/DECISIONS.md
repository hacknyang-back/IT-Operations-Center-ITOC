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
