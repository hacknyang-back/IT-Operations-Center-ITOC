# 검증 기록

최신이 위. 판정 용어는 [docs/QUALITY_GATES.md](docs/QUALITY_GATES.md) 1절을 따른다. 실행하지 않은 검사는 통과로 세지 않는다. 이 기록은 인증이 아니다.

## 2026-12-16 · 커밋 63be5bd · 개발 VM 2 vCPU / RAM 3.8GB
환경: Ubuntu 22.04.5, Node 26.15.0, PostgreSQL 18.7. 이 커밋 이후의 v3 적용 커밋은 문서와 안내 문구만 바꾼다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·포맷 | oxlint, Prettier | PASS | 경고 0 |
| 타입 검사·웹 빌드 | tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest 5.1.2, 실제 PostgreSQL `itoc_test` | PASS | 108개 통과, 0 실패, 건너뜀 없음 |
| ↳ 권한 매트릭스 | 위에 포함 | PASS | 권한 13개 × 역할 4개 = 52칸 |
| ↳ 로그인 없이 열리는 API 목록 | 위에 포함 | PASS | `POST /api/auth/login`, `GET /api/health`뿐 |
| ↳ 감사 로그 수정·삭제 거부 | 위에 포함 | PASS | DB가 거부 |
| E2E | Playwright 1.66.0, Chromium, 예시 데이터 | PASS | 9개 통과 (로그인·비밀번호 변경·장애 안내) |
| 마이그레이션 0003을 기존 DB에 적용 | `pnpm db:migrate`, 개발 DB | PASS | 사용자 206명·요청 1,347건(예시 데이터 기준) 유지, 기본값 적용 |
| 4개 역할 실제 로그인 | 개발 서버에 브라우저(Chromium)로 접속 | PASS | `emp001`·`agent01`·`lead`·`admin` 로그인, 감사 로그에 `LOGIN` 기록 |
| 개발 서버의 저장소 파일 노출 차단 | Vite `/@fs/` 경로 직접 요청 | PASS | `.env`·`.git/config`·`CLAUDE.md`·`package.json` 모두 403 |

### 검증하지 않은 것
| 항목 | 판정 | 예정 |
|---|---|---|
| Windows 브라우저에서 접속 | NOT TESTED | 사용자 확인 필요 |
| 시연 시나리오 ①~⑩ | NOT TESTED | 기능 미구현, Phase 2~7 |
| UI 감사 (폭·테마·언어 12조합, 접근성) | NOT TESTED | Phase 1.5부터 |
| 보안 도구 점검 (SAST·SCA·비밀정보·DAST·악성코드·네트워크·격리·무결성) | NOT TESTED | Phase 6 |
| 로그인 응답 시간 차이로 아이디를 추측할 수 있는지 측정 | NOT TESTED | Phase 6. 없는 아이디도 해시를 계산하도록 구현했으나 시간은 재지 않음 |
| HTTPS·systemd·재부팅 후 자동 기동·백업 복원 | NOT TESTED | Phase 6 |
| 동시 사용자 부하 시험 | NOT TESTED | Phase 7 |

## 2026-12-16 · Phase 1 종료 시점 기록 · 커밋 34fe2bd · 같은 VM
당시 실행한 결과이며 이후 코드가 바뀌었다. 현재 상태는 위 `63be5bd` 기록이 기준이다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 린트·타입 검사·빌드 | oxlint, Prettier, tsc, Vite | PASS | 오류 0 |
| 단위·API 테스트 | Vitest | PASS | 105개 통과 |
| E2E | Playwright | PASS | 9개 통과 |

## 2026-12-16 · Phase 0 종료 시점 기록 · 커밋 7998da9 · 같은 VM
당시 `docs/PROGRESS.md`에 적은 값을 옮긴 것으로, 다시 실행하지 않았다.

| 항목 | 도구/방법 | 판정 | 결과 |
|---|---|---|---|
| 단위·API 테스트 | Vitest | PASS | 13개 통과 |
| E2E 스모크 | Playwright | PASS | 2개 통과 |
