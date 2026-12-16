# 기능 인벤토리

구현된 기능만 등록한다. 실측은 실제 앱을 직접 조작해 확인한 것으로, 자동 테스트와 따로 센다. Phase 7에서 전수 실측한다.

요약(2026-12-16): 기능 7개 중 2개 실측 PASS, 5개 NOT TESTED (자동 테스트는 7개 모두 통과, 커밋 `63be5bd`).

| ID | 기능 | 역할 | 화면 경로 | API | 자동 테스트 | 실측 판정 | 날짜·커밋 | 비고 |
|---|---|---|---|---|---|---|---|---|
| F-AUTH-01 | 로그인 | 전체 | /login | POST /api/auth/login, GET /api/auth/me | auth.test.ts, e2e/auth.spec.ts | PASS | 2026-12-16 · 63be5bd | 4개 역할, 예시 데이터 |
| F-AUTH-02 | 로그아웃 | 전체 | 상단바 | POST /api/auth/logout | auth.test.ts, e2e/auth.spec.ts | NOT TESTED | | |
| F-AUTH-03 | 비밀번호 변경 | 전체 | /change-password | POST /api/auth/change-password | auth.test.ts, e2e/auth.spec.ts | NOT TESTED | | |
| F-AUTH-04 | 첫 로그인 비밀번호 변경 강제 | 전체 | /change-password | 다른 API는 403 | authz.matrix.test.ts, e2e/auth.spec.ts | NOT TESTED | | |
| F-AUTH-05 | 5회 실패 시 10분 잠금, IP당 시도 제한 | 전체 | /login | POST /api/auth/login | auth.test.ts | NOT TESTED | | |
| F-AUD-01 | 로그인 관련 감사 기록 | 시스템 | 없음 (조회 화면은 Phase 6) | 없음 | auth.test.ts, constraints.test.ts | PASS | 2026-12-16 · 63be5bd | 실측은 로그인 성공 기록만 |
| F-SYS-01 | 서버 장애 안내와 다시 시도 | 전체 | 모든 화면 | GET /api/auth/me | e2e/auth.spec.ts | NOT TESTED | | |

## 결함

실측에서 찾은 결함은 아직 없다.
