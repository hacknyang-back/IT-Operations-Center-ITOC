# 개발 기록

최신이 위. 시각과 커밋은 `git log` 기준(KST).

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
