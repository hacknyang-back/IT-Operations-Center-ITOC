# 진행 상황 — 2026-12-16 · 커밋 a008178

전체 상태와 개발 메모는 [PROJECT_STATUS.md](../PROJECT_STATUS.md), 검증 기록은 [VERIFICATION.md](../VERIFICATION.md).

## 현재 상태
- **Phase 1.5~5와 일괄 검증: 완료.** `1968ecb`에서 테스트 201개, E2E 15개, UI 감사 720회 방문 0건, 보안 도구 점검 0건
- **Phase 6(보안·운영): 진행 중.** 계획 승인됨(2026-12-16)

| Phase 6 작업 | 상태 |
|---|---|
| 1. 사용자 관리·감사 로그 | API와 테스트 완료(`a008178`). **화면은 아직 없음** |
| 2. Security & Trust (`/trust`, `/security`) | 시작 전 |
| 3. E2E·UI 감사를 운영용 nginx + HTTPS + 빌드 결과로 실행 | 시작 전 |
| 4. `deploy/` 스크립트, systemd, 백업·복원, `itoc doctor` | 시작 전 |
| 5. `scripts/security/run-all.sh`, ZAP, ClamAV | 시작 전 |
| 6. sudo 없이 예행 → 사용자에게 실행 요청 | 시작 전 |

`a008178`에서 lint·typecheck 통과, 테스트 211개 통과. E2E·UI 감사·보안 도구 점검은 이 커밋에서 다시 돌리지 않았다(RETEST NEEDED).

서버에는 아직 아무것도 설치하거나 바꾸지 않았다. 개발 DB 이름은 지금도 `itoc`이고 `.env`도 그대로다.

## 정한 결정 (사용자, 2026-12-16)
1. **DB 분리**: 지금의 `itoc`를 `itoc_dev`로 이름만 바꿔 개발용으로 쓰고, 운영용 `itoc`를 새로 만든다. 기존 데이터는 지우지 않는다.
2. **운영은 예시 데이터로 시작**: 설치 직후 시연할 수 있고 화면에 "예시 데이터" 배지가 뜬다. 실제 업무에 쓰기 시작할 때는 빈 DB로 새로 설치한다.
3. `sudo`가 필요한 단계는 스크립트로 만들고 사용자에게 실행을 요청한다.

### 승인된 계획의 설계
- 운영 DB는 전용 계정(`itoc_prod_owner`, `itoc_prod_app`, `itoc_backup`)만 접속한다. 개발 `.env`의 비밀번호로는 접속할 수 없고, 개발 계정 비밀번호는 바꾸지 않는다.
- `db:reset`은 `itoc_dev`·`itoc_test`만 허용하고 `itoc`는 항상 거부한다.
- 운영 API는 3000, 개발 API는 3001 포트를 쓴다.
- 검증 결과를 커밋하면 커밋이 바뀌므로, `/api/health`에 코드가 마지막으로 바뀐 커밋(`codeCommit`)을 추가해 Security & Trust의 빌드 불일치 경고에 쓴다.
- 첨부는 API가 직접 보낸다(`X-Accel-Redirect` 미사용). 디스크 여유·백업 시각은 공개 `/api/health`가 아니라 `itoc doctor`에서만 보여 준다. 구현할 때 DESIGN.md를 먼저 고친다.
- ZAP은 `itoc_test`를 쓰는 시험 서버에만 돌린다.
- 부하 시험, 기능 전수 실측, `v1.0.0` 릴리스, 사용자 안내서는 Phase 7.

## 내일 첫 작업
**사용자 관리(`/users`)와 감사 로그(`/audit`) 화면을 만든다.**
1. `apps/web/src/routes/_app/users.tsx`(관리자): 목록, 등록·수정, 비밀번호 초기화, 임시 비밀번호 한 번 표시, 미완료 건수에서 요청 목록으로 이동
2. `apps/web/src/routes/_app/audit.tsx`(팀장·관리자): 기간·행위·행위자·대상 조건, 변경 전후. `components/changes.tsx`의 값 표시를 함께 쓴다
3. `_app.tsx`의 `NAV`, i18n 한/영, `scripts/ui-audit.ts`의 `ROUTES`, `docs/FEATURE_INVENTORY.md`에 등록
4. `apps/api/test/users.test.ts`의 "미완료 건수" 테스트는 진행 중인 요청이 없으면 비교 없이 끝난다. 요청을 직접 만들어 항상 비교하게 고친다

이어서 위 표의 2번부터 진행한다.

## 사용자가 할 일
- 지금은 없음. 배포 스크립트가 준비되면 보안 도구 설치 → 개발 DB 분리 → 운영 설치 명령을 한 번에 안내한다.
