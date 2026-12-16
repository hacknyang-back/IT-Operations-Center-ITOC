# 진행 상황 (Claude가 매 Phase 종료 시 갱신)

## 현재
- Phase: 1 완료 → 2 (요청 흐름, 기능 1·2·3) 시작 전
- 다음 작업: Plan 모드로 Phase 2 계획 → 요청 등록 API(채번 동시성 포함)와 직원 포털

## Phase 체크
| Phase | 상태 | 완료일 | 비고 |
|---|---|---|---|
| 0. 뼈대 | ✅ | 2026-12-16 | Vitest 13개, E2E 스모크 2개 통과. Windows 브라우저 접속은 사용자 확인 대기 |
| 1. 데이터·인증 | ✅ | 2026-12-16 | 4개 역할 로그인 확인, Vitest 105개(권한 매트릭스 52칸 포함), E2E 9개 통과 |
| 2. 요청 흐름 (기능 1·2·3) | ⬜ | | |
| 3. 자산 대장 (기능 7) | ⬜ | | |
| 4. IP 대장 (기능 8) | ⬜ | | |
| 5. 대시보드·보고서 (기능 4·5) | ⬜ | | |
| 6. 보안·운영 (기능 6, Linux) | ⬜ | | |
| 7. 검증·마감 | ⬜ | | |

## 시연 시나리오 (E2E)
| # | 시나리오 | 상태 |
|---|---|---|
| ① | 직원 요청 등록·첨부·현황·재오픈 | ⬜ |
| ② | 배정·작업·투입시간·결과 기록 | ⬜ |
| ③ | 자체 정기점검 → 대시보드·보고서 반영 | ⬜ |
| ④ | 장비 등록·사용자/위치/상태 이력 | ⬜ |
| ⑤ | 서브넷/VLAN/IP 등록·중복 차단·자산 연결 | ⬜ |
| ⑥ | 요청 → 장비 → IP 관계 확인 | ⬜ |
| ⑦ | 팀장 담당자별·기간별 확인, Excel/PDF | ⬜ |
| ⑧ | 직원 계정 관리 URL·API 접근 거부 | ⬜ |
| ⑨ | 재부팅 후 자동 기동, 백업 실제 복원 | ⬜ |
| ⑩ | 동시 10명 부하 시험 실측 | ⬜ |

## 다음 세션에게 남기는 메모
- API 앱은 `buildApp(databaseUrl)`(`apps/api/src/app.ts`)로 만들고 테스트는 `app.inject`를 쓴다. 테스트 DB는 실행마다 초기화되며 앱은 `itoc_app` 권한으로 접속한다.
- 테스트 파일은 순차로 돌며 `itoc_test`를 공유한다. 사용자는 `createUser`, 로그인은 `sessionHeaders`(`apps/api/test/helpers.ts`)로 만든다. `seed.test.ts`가 DB를 초기화하므로 다른 파일의 데이터가 남아 있다고 가정하지 말 것.
- E2E도 `itoc_test`를 쓰므로 `pnpm test`와 동시에 실행하지 말 것. `pnpm dev`와는 함께 실행할 수 있다.
- 새 라우트는 `config.access`를 선언한다. 권한을 추가하면 `packages/shared/permissions.ts`와 `authz.matrix.test.ts`의 기대값을 함께 고친다.
- 감사 로그는 변경과 같은 트랜잭션에서 `writeAudit(tx, req, …)`로 남긴다.
- `ticket_events`: 담당자 변경의 값은 사용자 id 문자열, 재오픈은 `REOPEN`(RESOLVED→IN_PROGRESS)으로 기록한다(시드와 같은 규칙).
- 시연 계정: `emp001`(직원), `agent01`~`agent04`, `lead`, `admin`. 비밀번호는 `.env`의 `SEED_PASSWORD`. 나머지 직원(`emp002`~)은 첫 로그인에서 비밀번호를 바꿔야 한다.
- 새 라우트는 `apps/api/src/modules/<도메인>/routes.ts`에 두고 `app.ts`에서 `/api` 접두사로 등록한다. 오류는 공통 핸들러가 `{ error: { code, message, details? } }`로 바꾼다.
- 로그인 후 홈(`apps/web/src/routes/_app/index.tsx`)은 빈 화면이다. Phase 2에서 역할별 첫 화면으로 바꾸고 메뉴를 추가한다.

## 알려진 문제
- 사용자·권한 관리 화면과 감사 로그 화면의 Phase가 MASTER_PROMPT에 명시되지 않아 Phase 6(기능 6 마무리)에서 만든다. 운영용 최초 관리자 생성 스크립트도 Phase 6.
- 계정 잠금은 아이디 기준이라, 남의 아이디로 일부러 5회 틀려 10분간 잠글 수 있다. 감사 로그(`ACCOUNT_LOCK`)로 추적한다.
- 개발과 운영이 같은 VM·같은 DB 이름(`itoc`)을 쓰도록 설계되어 있다. `db:reset`은 `/opt/itoc/current`가 있으면 거부하지만, Phase 6 배포 전에 운영 DB를 분리할지 결정해야 한다.
- `pnpm install` 때 `@tanstack/*  skills` 승인 안내가 나온다. 에이전트용 부가 기능이라 승인하지 않았고 동작에 영향 없다.

## 사람이 해야 할 일 (sudo 등)
- Windows 브라우저에서 `http://<VM-IP>:5173` 접속 확인 (`pnpm dev` 실행 중)
- GitHub 저장소가 PUBLIC이다. 세팅 체크리스트 권장대로 비공개로 바꿀지 결정
