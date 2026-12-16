# v3 업그레이드 적용 지침 (Claude CLI용)

이 폴더(`docs/upgrade-v3/`)는 사람이 복사해 넣은 개정 키트다. 진행 중인 개발을 끊지 않고 아래 순서대로 적용한다.

## 이미 덮어써진 파일 (확인만)
- `docs/MASTER_PROMPT.md` → v3
- `docs/QUALITY_GATES.md` (신규), `docs/BRAND.md` (신규)
- `docs/brand/hacknyang-itoc-atlas.svg`, `.png` (공식 브랜드 카드 — 수정 금지)

## 적용 순서
0. 현재 상태: **Phase 1 완료·push됨, Phase 2 시작 전.** 작업 트리가 깨끗한지(`git status`) 확인한다. 깨끗하지 않으면 멈추고 보고한다.
1. `docs/upgrade-v3/` 안의 파일과 `docs/MASTER_PROMPT.md`, `docs/QUALITY_GATES.md`, `docs/BRAND.md`를 읽는다.
2. **CLAUDE.md 병합**: 기존 `CLAUDE.md`를 통째로 바꾸지 말고 `docs/upgrade-v3/CLAUDE.v3.md`를 기준으로 합친다. Phase 0에서 실제로 만든 명령어·경로·규칙은 유지하고, v3의 새 규칙(i18n, 디자인 시스템, 데이터 출처, 정직성 판정 용어, 루트 문서 세트, Phase 종료 절차)을 추가한다. 150줄 안쪽으로 유지.
3. **DESIGN.md 패치**: `docs/upgrade-v3/DESIGN_PATCH.md` 내용을 `docs/DESIGN.md`에 반영. `app_settings`·`users.locale/theme`는 Phase 1 마이그레이션이 이미 적용됐으므로 **새 마이그레이션**으로 추가하고 seed(`data_mode='SAMPLE'`)와 테스트를 갱신한다.
4. **상태 문서 이전**: `docs/PROGRESS.md` 내용을 루트 `PROJECT_STATUS.md`로 옮기고(QUALITY_GATES.md 2절 형식), Phase 표에 **1.5 디자인 시스템·브랜드**를 Phase 1과 2 사이에 추가. `docs/PROGRESS.md`는 "PROJECT_STATUS.md로 이동함" 한 줄만 남기거나 삭제.
5. **루트 문서 세트 생성**: `README.md`(브랜드 카드 이미지 헤더 포함, 아직 내용은 골격), `CHANGELOG.md`, `DEV_LOG.md`(Phase 0부터 git log로 복원), `VERIFICATION.md`(Phase 0·지금까지 실제로 돌린 검증만, 나머지는 NOT TESTED), `SECURITY.md`, `VERSION`(`0.1.0-dev`), `docs/FEATURE_INVENTORY.md`(지금까지 구현된 것만 등록).
6. `docs/DECISIONS.md`에 v3 적용 결정 기록 (디자인 시스템 도입 시점 = Phase 1.5, 루트 문서 세트 도입, DB 3분리안은 권장·미확정).
7. 커밋: `docs: apply v3 master prompt (verification records, security gates, design system, Atlas brand)` → push.
8. 사용자에게 5줄 보고하고 멈춘다. 사용자가 진행을 지시하면 **Phase 1.5**(BRAND.md 4절 순서)를 Plan 모드로 계획부터 보여 준다. Phase 2는 1.5가 끝난 뒤.

## 주의
- 디자인 시스템 저장소 읽기는 `gh` 인증이 필요하다. 실패하면 멈추고 사용자에게 `gh auth status` 확인을 요청한다.
- 이 업그레이드 자체로 기능 코드를 바꾸지 않는다 (마이그레이션 추가 제외). 적용 후 `pnpm lint && pnpm typecheck && pnpm test`가 여전히 녹색인지 확인한다.
- `VERIFICATION.md`에 Phase 1 결과(테스트 105개, E2E 9개 등)는 **git log와 실제 재실행으로 확인한 값만** 적는다. 다시 돌리지 않은 것은 날짜·커밋을 붙여 "Phase 1 종료 시점 기록"으로 표시.
- 적용이 끝나면 `docs/upgrade-v3/`는 그대로 커밋해 두어도 된다 (이력 보존).
