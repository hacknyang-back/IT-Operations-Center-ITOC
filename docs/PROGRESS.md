# 진행 상황 — 2026-12-17 · 커밋 9175133

전체 상태와 개발 메모는 [PROJECT_STATUS.md](../PROJECT_STATUS.md), 검증 기록은 [VERIFICATION.md](../VERIFICATION.md), 운영 방법은 [OPERATIONS.md](OPERATIONS.md).

## Phase 6 (보안·운영)

| 작업 | 상태 |
|---|---|
| 1. 사용자 관리·감사 로그 | 완료 (`320f0ce`) |
| 2. Security & Trust (`/trust`, `/security`) | 시작 전 |
| 3. E2E·UI 감사를 운영용 nginx + HTTPS + 빌드 결과로 실행 | 완료 (`cb296b8`) |
| 4. `deploy/` 스크립트, systemd, 백업·복원, `itoc doctor` | 작성과 예행 완료 (`9175133`). **실제 설치 전** |
| 5. `scripts/security/run-all.sh`, ZAP, ClamAV | 시작 전 |
| 6. 사용자에게 실행 요청 | 대기 중 (아래) |

서버에는 아직 아무것도 설치하거나 바꾸지 않았다. 개발 DB 이름은 지금도 `itoc`이고 `.env`도 그대로다. 분리하기 전까지 `pnpm dev`는 동작하지만 `pnpm db:reset`은 거부된다.

## 사용자가 할 일
[OPERATIONS.md](OPERATIONS.md)의 "처음 설치" 순서대로:
1. `sudo bash deploy/split-dev-db.sh`
2. `sudo bash deploy/install.sh dist/itoc-0.1.0-dev.tar.gz`
3. Windows에서 `https://<VM-IP>` 접속 확인, CA 인증서 설치
4. 재부팅한 뒤 `sudo itoc doctor` (시나리오 ⑨)

## 다음 작업
1. 설치 결과 확인: doctor의 실패·경고 수정, 시나리오 ⑨ 판정 기록
2. Security & Trust: `/api/health`에 코드가 마지막으로 바뀐 커밋(`codeCommit`)을 추가해 빌드 불일치 경고에 쓴다. 공개 `/trust`에는 요약만
3. `scripts/security/run-all.sh`와 도구 설치 스크립트. ZAP은 `itoc_test`를 쓰는 시험 서버에만 돌린다
4. Phase 7: 부하 시험, 기능 전수 실측, 사용자 안내서, `v1.0.0`
