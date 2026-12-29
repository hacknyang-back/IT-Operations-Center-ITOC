# 기능 인벤토리

구현된 기능만 등록한다. 실측은 실제 앱을 브라우저로 직접 조작해 확인한 것으로, 자동 테스트와 따로 센다. 지금까지의 실측은 시험 DB(`itoc_test`)의 예시 데이터로 했고, 적힌 커밋 시점의 결과다. Phase 7에서 최종 커밋으로 전수 실측한다.

요약(2026-12-29): 기능 63개 중 34개 실측 PASS, 29개 NOT TESTED. AI 보안 기능(F-AI)의 실측은 개발 서버(`itoc_dev`)와 Chromium으로 했다. 2026-12-29에 d269e2b로 적힌 것은 저장소 주인이 발행한 v1.3.0으로 직접 했다.

| ID | 기능 | 역할 | 화면 경로 | API | 자동 테스트 | 실측 판정 | 날짜·커밋 | 비고 |
|---|---|---|---|---|---|---|---|---|
| F-AUTH-01 | 로그인 (로그인 전에 열려던 화면으로 복귀) | IT팀 | /login | POST /api/auth/login, GET /api/auth/me | auth.test.ts, e2e/auth.spec.ts | PASS | 2026-12-16 · 596a26b | 3개 역할 |
| F-AUTH-02 | 로그아웃 | IT팀 | 사이드바 | POST /api/auth/logout | auth.test.ts, e2e/auth.spec.ts | NOT TESTED |  |  |
| F-AUTH-03 | 비밀번호 변경 | IT팀 | /change-password | POST /api/auth/change-password | auth.test.ts, e2e/auth.spec.ts | NOT TESTED |  |  |
| F-AUTH-04 | 첫 로그인 비밀번호 변경 강제 | IT팀 | /change-password | 다른 API는 403 | authz.matrix.test.ts, e2e/auth.spec.ts | NOT TESTED |  |  |
| F-AUTH-05 | 5회 실패 시 10분 잠금, IP당 시도 제한 | IT팀 | /login | POST /api/auth/login | auth.test.ts | NOT TESTED |  |  |
| F-UI-01 | 한국어/English, 라이트/다크 (계정에 저장) | 전체 | 상단바 | PATCH /api/auth/me | auth.test.ts, UI 감사 | PASS | 2026-12-16 · 596a26b |  |
| F-UI-02 | 디자인 네 가지 Ember·클래식·아레나·한 화면 (브라우저에 저장) | 전체 | 상단바 | 없음 | e2e/look.spec.ts | PASS | 2026-12-17 · ee345b0 | 개발 DB의 예시 데이터 |
| F-REQ-01 | 간편 접수 (위치·부서·이름·내선·문제 내용. 선택: 사번 조회, 장비, 유형, 첨부) | 직원 | / | GET /api/intake/context, POST /api/intake/{employee,tickets} | intake.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-17 | 개발 DB에서 접수부터 종결까지 조작 |
| F-REQ-02 | 요청번호 + 확인코드로 조회 | 직원 | /lookup, /requests/:no | POST /api/intake/access | intake.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d | D-1 |
| F-REQ-03 | 같은 브라우저에서 내 요청 보기·지우기 | 직원 | / | GET·DELETE /api/intake/tickets | intake.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-REQ-04 | 답글·완료 확인·재오픈·취소 | 직원 | /requests/:no | POST …/comments, …/transitions | intake.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-REQ-05 | 중복·대량 접수 방지 | 시스템 | / | POST /api/intake/tickets | intake.test.ts | NOT TESTED |  |  |
| F-TKT-01 | 접수함 (상태별 숫자 카드·필터·검색·정렬·키보드 이동) | IT팀 | /tickets | GET /api/tickets | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-TKT-02 | 배정·처리·보류·해결·취소 | IT팀 | /tickets/:id | POST …/assignee, …/transitions | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-TKT-03 | 답변·내부 메모 | IT팀 | /tickets/:id | POST …/comments | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-TKT-04 | 작업 시간과 증빙 파일 | IT팀 | /tickets/:id | POST …/work-logs, …/attachments | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d |  |
| F-TKT-05 | 전화·구두 요청 대리 등록, 확인코드 재발급 | IT팀 | /tickets/new | POST /api/tickets, …/access-code | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 23e6b2d | 재발급은 자동 테스트만 |
| F-TKT-06 | 자체 업무 등록 | IT팀 | /tickets/new | POST /api/tickets/internal | tickets.test.ts, e2e/scenarios.spec.ts | NOT TESTED |  |  |
| F-TKT-07 | 계정·권한 요청의 본인 확인 기록 | IT팀 | /tickets/:id | POST …/identity | tickets.test.ts, e2e/scenarios.spec.ts | NOT TESTED |  |  |
| F-TKT-08 | 요청 → 장비 → IP·서브넷·VLAN, 과거 이력 | IT팀 | /tickets/:id | GET /api/tickets/:id | tickets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 8a1c9d4 |  |
| F-TKT-09 | 비슷한 해결 사례 제안 | IT팀 | /tickets/:id | GET …/similar | tickets.test.ts | NOT TESTED |  |  |
| F-TKT-10 | 무응답 자동 종결 (기본 7일, 관리자가 1시간~30일로 바꿈) | 시스템·관리자 | /users | GET·PATCH /api/settings | tickets.test.ts, e2e/convenience.spec.ts | NOT TESTED |  |  |
| F-TKT-11 | 떠 있는 대화창, 사진 확대·원본, 쓰던 글 보존, 안 읽은 수, 내 말 지우기 | IT팀 | /tickets/:id | POST …/read, DELETE /api/{comments,attachments}/:id | chat.test.ts, e2e/convenience.spec.ts | NOT TESTED |  | 화면은 2026-12-24에 브라우저로 확인 |
| F-TKT-12 | 동료에게 묻기, 내게 온 부탁, 주고받은 이력 | IT팀 | /feedback, /tickets/:id | GET /api/feedback, POST …/feedback, …/answer | chat.test.ts, e2e/convenience.spec.ts | NOT TESTED |  |  |
| F-SEAT-01 | 자리 배치도 (찾기, 요청에서 이동, 끌기·키보드로 고치기) | IT팀·관리자 | /seats | /api/seats | seats.test.ts, e2e/convenience.spec.ts | NOT TESTED |  | 대장에 등록된 자료 기준 |
| F-SYS-04 | 바뀐 것을 바로 알림 (SSE, 끊기면 다시 잇기) | 전체 | 모든 화면 | GET /api/events, /api/intake/events | events.test.ts, e2e/convenience.spec.ts | NOT TESTED |  |  |
| F-UI-03 | 휴대폰 아래쪽 메뉴와 처리 버튼 (320·360·390px) | IT팀 | 모든 화면 | 없음 | e2e/convenience.spec.ts | NOT TESTED |  | 실제 휴대폰은 TO_VERIFY |
| F-REQ-06 | 공용 PC에서 조회 끝내기 | 직원 | 직원 화면 위쪽 | DELETE /api/intake/tickets | intake.test.ts, e2e/convenience.spec.ts | NOT TESTED |  |  |
| F-NTF-01 | 앱 내 알림 | IT팀 | /notifications | GET /api/notifications | tickets.test.ts | NOT TESTED |  |  |
| F-AST-01 | 장비 목록·검색·필터·CSV 내려받기 | IT팀 | /assets | GET /api/assets, …/export | assets.test.ts | PASS | 2026-12-16 · 69f3afe |  |
| F-AST-02 | 장비 등록·수정 | 관리자 | /assets/new, /assets/:id | POST·PATCH /api/assets | assets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 69f3afe |  |
| F-AST-03 | 지급·회수·상태 변경과 이력 | 관리자 | /assets/:id | POST …/{assign,return,status} | assets.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 69f3afe | 회수·상태 변경은 자동 테스트만 |
| F-AST-04 | 장비·직원 CSV 가져오기 | 관리자 | /assets, /employees | POST …/import | assets.test.ts | PASS | 2026-12-16 · 69f3afe | 장비 파일(CP949)로 실측 |
| F-EMP-01 | 직원 대장, 부서·위치 관리 | 관리자 | /employees | /api/{employees,departments,locations} | assets.test.ts | PASS | 2026-12-16 · 69f3afe |  |
| F-NET-01 | VLAN·서브넷 등록·수정, 겹침 차단 | 관리자 | /network | /api/{vlans,subnets} | network.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 8a1c9d4 |  |
| F-NET-02 | IP 할당·변경·반납과 이력, 중복 차단 | 관리자 | /network/:id | /api/ips | network.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 8a1c9d4 | 대장에 등록된 데이터 기준 |
| F-NET-03 | 주소 맵, 빈 IP 추천, IP 검색·내려받기 | IT팀 | /network/:id, /network/ips | GET /api/{subnets,ips} | network.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 8a1c9d4 |  |
| F-NET-04 | 막힌 중복 등록 기록 | IT팀 | /network/duplicates | GET /api/ip-duplicates | reports.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 596a26b |  |
| F-DSH-01 | 대시보드 (숫자 → 근거 목록, 계산 조건 표시) | IT팀 | /dashboard | GET /api/dashboard | reports.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 596a26b |  |
| F-RPT-01 | 보고서 미리보기와 합계 검증 | IT팀 | /reports | GET /api/reports | reports.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 596a26b | 담당자는 본인 실적만 |
| F-RPT-02 | Excel·CSV·PDF 내려받기와 출력 이력 | IT팀 | /reports | GET /api/reports/export | reports.test.ts, e2e/scenarios.spec.ts | PASS | 2026-12-16 · 596a26b | 실측은 PDF 내용까지, Excel·CSV는 내려받기까지 |
| F-USR-01 | IT팀 계정 등록·수정·사용 중지, 임시 비밀번호 초기화(24시간 기한) | 관리자 | /users | /api/users, …/reset-password | users.test.ts, e2e/admin.spec.ts | NOT TESTED |  |  |
| F-AUD-02 | 감사 로그 조회 (기간·행위·행위자·대상, 변경 전후) | 팀장·관리자 | /audit | GET /api/audit-logs | users.test.ts, e2e/admin.spec.ts | NOT TESTED |  |  |
| F-AUD-01 | 로그인·대장 변경·보고서 출력 감사 기록 | 시스템 | /audit | 없음 | auth.test.ts, constraints.test.ts, reports.test.ts | PASS | 2026-12-16 · 63be5bd | 실측은 로그인 기록만 |
| F-SYS-02 | 다른 사람이 먼저 바꾼 내용 알림(장비·서브넷·VLAN·IP·직원·부서·계정·요청) | IT팀 | 각 수정 창 | 수정 API의 `version` | concurrency.test.ts, e2e/together.spec.ts | NOT TESTED |  | 자동 시험은 브라우저 두 개로 실행. 두 사람·두 PC는 TO_VERIFY |
| F-SYS-03 | 사용 한도(첨부 하루 크기·디스크 여유, 답글 수, 주소별 요청 수)와 안내 | 전체 | 첨부·답글 칸 | 첨부·답글 API, nginx | gate.test.ts, intake.test.ts, tickets.test.ts, e2e/gateway.spec.ts | NOT TESTED |  |  |
| F-SYS-01 | 서버 장애 안내와 다시 시도 | 전체 | 모든 화면 | GET /api/auth/me | e2e/auth.spec.ts | NOT TESTED |  |  |
| F-SEC-01 | Security & Trust 요약 (판정 집계, 빌드 불일치 경고) | 전체 | /trust | GET /security-trust.json | trust.spec.ts, scripts/security/trust.test.ts | NOT TESTED |  | 자동 테스트(E2E)와 화면 감사는 통과. 브라우저로 직접 조작한 실측은 아직 안 함 |
| F-SEC-02 | Security & Trust 상세 (분야별 근거, 수정 이력, 남은 위험) | 팀장·관리자 | /security | GET /security-trust.json | e2e/trust.spec.ts | NOT TESTED |  | 자동 테스트(E2E)와 화면 감사는 통과. 브라우저로 직접 조작한 실측은 아직 안 함 |
| F-SEC-03 | 보안 점검 실행기 (15개 분야, 결과 파일·문서 생성) | 개발자 | 없음 | scripts/security/run-all.sh | scripts/security/trust.test.ts | PASS | 2026-12-17 · 6392710 | 15개 분야 전체를 한 번 실행. 운영 첨부 파일·백업 복원은 관리자 권한이 필요해 NOT TESTED |
| F-OPS-01 | 운영 설치, 개발 DB 분리 | 서버 관리자 | 없음 | deploy/install.sh, split-dev-db.sh | scripts/release/rehearse.sh | NOT TESTED |  | 예행만 통과 |
| F-OPS-02 | 업그레이드(실패 시 자동 복귀)·롤백 | 서버 관리자 | 없음 | deploy/upgrade.sh, rollback.sh | scripts/release/rehearse.sh | NOT TESTED |  | 예행만 통과 |
| F-OPS-03 | 매일 백업, 복원 비교 | 시스템·서버 관리자 | 없음 | deploy/backup.sh, restore.sh | scripts/release/rehearse.sh | NOT TESTED |  | 예행만 통과 |
| F-OPS-04 | 운영 점검 `itoc doctor` | 서버 관리자 | 없음 | deploy/itoc | scripts/release/rehearse.sh | NOT TESTED |  | 예행만 통과 |
| F-AI-01 | "AI 사용" 탭: 매뉴얼, 급한 사람에게 "인터넷을 끊고 전화" 먼저 | 직원 | /ai, /ai/manual | GET /api/intake/ai/context | ai.checks.test.ts, e2e/ai-security.spec.ts | PASS | 2026-12-29 · 282f29b | 매뉴얼 v1.0, 전화번호가 있을 때와 없을 때, PC와 휴대폰 너비 |
| F-AI-02 | 내 PC 점검(1회용 코드, 내려받기, 결과 보기) | 직원 | /ai/check | /api/intake/ai/check-codes, /checks | ai.checks.test.ts, ai.check-program.test.ts | PASS | 2026-12-28 · 7d5ee20 | 우분투와 Windows Server 2022(2026-12-28 · f715ba6), Windows 10(2026-12-29 · d269e2b, 저장소 주인이 직접). Windows 11은 NOT TESTED |
| F-AI-03 | AI 사고 신고 | 직원 | /ai/report | POST /api/intake/tickets | intake.test.ts | PASS | 2026-12-29 · d269e2b | 저장소 주인이 Windows 10에서 직접. P1(긴급)으로 들어옴. 기존 접수를 그대로 쓴다 |
| F-AI-04 | PC 현황, 점검 결과, 장비와 잇기 | IT팀(잇기는 팀장·관리자) | /ai-security | /api/ai/pcs, /checks | ai.checks.test.ts | NOT TESTED |  | 목록은 브라우저로 보았고, 잇기는 자동 시험만 |
| F-AI-05 | 스킬 승인·거절·거두기 | 팀장·관리자 | /ai-security?view=skills | /api/ai/skills | ai.guard.test.ts | PASS | 2026-12-28 · de944e3 |  |
| F-AI-06 | 문지기와 막은 기록 | 개발자, IT팀 | /ai-security?view=blocks | /api/ai-guard/* | ai.guard-program.test.ts | PASS | 2026-12-28 · de944e3 | 진짜 Claude Code로 우분투와 Windows Server 2022(2026-12-28 · f715ba6). Windows 10과 11은 NOT TESTED |
| F-AI-07 | 문지기 PC 등록, 토큰 거두기 | 팀장·관리자 | /ai-security?view=devices | /api/ai/devices | ai.guard.test.ts | NOT TESTED |  | 등록은 브라우저로 했고, 거두기는 자동 시험만 |
| F-AI-08 | 대표용 AI 보안 보고서 | 보고서 권한 | /reports?view=ai | GET /api/reports/ai-security(/export) | reports.test.ts | PASS | 2026-12-28 · 60355e2 | PDF 한 장 |
| F-AI-09 | AI 전용 계정과 닫힌 작업방 | 담당자 | 없음 | deploy/ai-room/ | 없음 | PASS | 2026-12-28 · f715ba6 | 저장소 주인이 개발 VM(Ubuntu 22.04, docker.io)에서 직접 돌림. 고친 관찰 프로그램도 Docker에서 돌림(2026-12-29 · d269e2b) |

## 결함

| 번호 | 심각도 | 내용 | 찾은 방법 | 수정 커밋 |
|---|---|---|---|---|
| D-1 | 중간 | 확인코드를 틀리면 오류 문구와 입력한 값이 함께 사라져 이유를 알 수 없음 | E2E ① | `aa9bfc3` |
| D-2 | 낮음 | PDF 보고서에서 표가 쪽을 넘으면 합계 행이 쪽마다 반복되어 그 쪽의 합처럼 보임 | 실측 | `596a26b` |
| D-3 | 높음 | 운영 nginx에서 장비 상세 `/assets/:id`를 새로고침하면 404. 빌드 파일 폴더와 주소가 겹침 | E2E ④ (운영 설정으로 실행) | `cb296b8` |
| D-4 | 낮음 | Zod가 eval을 시험해 CSP 위반이 콘솔에 남음 | UI 감사 (운영 설정으로 실행) | `cb296b8` |
| D-5 | 중간 | 같은 이름의 접수를 동시에 보내면 중복 확인과 횟수 제한을 모두 통과함 | 동시 작업 시험 | `a56abf8` |
| D-6 | 중간 | 겹치는 IP·서브넷을 동시에 등록하면 DB 교착으로 500 오류 | 동시 작업 시험 | `a56abf8` |
| D-7 | 높음 | 수정 창을 연 사이 다른 사람이 저장한 내용을, 오류를 보고 한 번 더 누르면 모르고 덮어씀 | 두 사람 E2E | `71c9dd3` |
| D-8 | 중간 | 확인코드를 동시에 재발급하면 이미 못 쓰는 코드를 안내하게 됨 | 동시 작업 시험 | `a56abf8` |
| D-9 | 중간 | 네트워크 장비를 수정하면 사용 중지된 관리 담당자가 지워짐 | 독립 검토 | `9e38234` |
| D-10 | 낮음 | 다른 탭에서 권한이 다른 사람으로 로그인하면 열어 둔 탭이 "권한 없음"만 되풀이하고, 요청 첨부는 계속 실패함 | 독립 검토 | `9cf7f48` |
| D-11 | 낮음 | 잘리거나 깨진 첨부 요청에 500 오류로 답함 | 보안 점검 04(ZAP) | `fd813a0` |
| D-12 | 중간 | v1.1.0까지의 코드에서 찾은 보안 약점 20건(중간 2, 낮음 18). 내용은 [점검 기록](security/2026-12-23-cloudflare-security-audit.md) | Cloudflare security-audit 스킬 | `d5310fb`..`69da8d8` |
| D-13 | 중간 | 다른 탭에서 로그아웃하면 열어 둔 탭이 곧바로 로그인 화면으로 가 쓰던 내용이 사라짐(v1.2.0 개발 중, 공개 전) | 두 탭 E2E | `7e04379` |
| D-14 | 낮음 | 로그인이 끝난 뒤 큰 첨부를 올리면 까닭(401) 대신 502가 나감(nginx 1.18) | E2E | `feff162` |
| D-15 | 중간 | 담당자가 바뀐 뒤 동료가 답하면, 더는 볼 수 없는 옛 담당자에게 알림이 가고 새 담당자에게는 가지 않음(v1.2.0 개발 중, 공개 전) | 독립 검토 | `72ac830` |
| D-16 | 낮음 | 직원의 답글 한도가 내부 메모까지 세어, 한도에 걸린 때로 메모가 몇 개인지 짐작할 수 있음(v1.1.1) | 독립 검토 | `72ac830` |
| D-17 | 낮음 | 담당자가 보는 동료의 업무량에, 자기는 볼 수 없는 민감 요청이 섞여 셈 | 독립 검토 | `72ac830` |
| D-18 | 낮음 | v1.1.1에서 올린 첨부가 마지막 메시지면 보아도 안 읽음으로 남음, 직원과 자리를 동시에 고치면 1초 안팎 기다림(공개 전) | 독립 검토 | `72ac830` |
| D-19 | 낮음 | 자리 배치도의 자리 버튼에서 화면 낭독기가 읽는 이름에 IP가 빠지고, 영어 화면에서 구역 이름이 번역될 수 있음(공개 전) | 전체 화면 감사 | `762d38b` |
| D-20 | 높음 | AI 보안 기능의 약점 9건(높음 1, 중간 7, 낮음 1, 공개 전). 내용은 [검토 기록](security/2026-12-28-ai-security-review.md) | 보안 검토 | v1.3.0 |
| D-21 | 중간 | AI 보안 기능의 약점 7건(중간 1, 낮음 6, 공개 전). 승인 창이 PC 점검보다 덜 찾음, 별표·중괄호 경로의 스킬이 통과함 등. 내용은 [검토 기록](security/2026-12-29-ai-security-review.md) | 보안 검토 | `ebc2dff`..`5cb68a5` |
| D-22 | 낮음 | "AI 보안"의 PC 현황 안내에서 링크가 색으로만 구분됨(공개 전) | 전체 화면 감사 | `38f8062` |
| D-23 | 중간 | 저장소 전체 검토에서 찾은 보안 약점 10건(중간 3, 낮음 7). 5건은 v1.2.1에도 있음. 내용은 [검토 기록](security/2026-12-29-full-security-review.md) | 보안 검토 | `de56551` |
