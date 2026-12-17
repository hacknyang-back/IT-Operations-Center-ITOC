# 진행 상황 — 2026-12-17 · 코드 커밋 6392710

> **Phase 6 당시의 기록이다.** 아래 "사용자가 할 일"과 "다음 작업"은 끝났거나 v1.0.0 범위에서 제외됐다. 현재 상태는 [PROJECT_STATUS.md](../PROJECT_STATUS.md).

전체 상태와 개발 메모는 [PROJECT_STATUS.md](../PROJECT_STATUS.md), 검증 기록은 [VERIFICATION.md](../VERIFICATION.md), 운영 방법은 [OPERATIONS.md](OPERATIONS.md).

## Phase 6 (보안·운영)

| 작업 | 상태 |
|---|---|
| 1. 사용자 관리·감사 로그 | 완료 (`320f0ce`) |
| 2. Security & Trust (`/trust`, `/security`) | 완료 (`e08b79b`) |
| 3. E2E·UI 감사를 운영용 nginx + HTTPS + 빌드 결과로 실행 | 완료 (`cb296b8`) |
| 4. `deploy/` 스크립트, systemd, 백업·복원, `itoc doctor` | 작성과 예행 완료 (`9175133`). **실제 설치 전** |
| 5. `scripts/security/run-all.sh`, ZAP, ClamAV | 완료, 15개 분야를 한 번에 실행(`6392710`). 점검 중 NUL 문자 500 오류를 찾아 고침. 결과는 [SECURITY_AND_TRUST.md](SECURITY_AND_TRUST.md) |
| 6. 운영 설치 | 사용자가 설치·재부팅·접속 확인을 마침(사용자 보고). 개발 DB는 `itoc_dev`로 분리됨 |
| 7. sudo 점검과 첫 업그레이드 | 사용자 실행 대기 (아래) |

## 사용자가 할 일
1. `sudo bash scripts/security/root-checks.sh` — 운영 첨부 파일 악성코드 검사와 백업 복원 비교. 한 번도 실행하지 않은 스크립트라 고칠 것이 나올 수 있다. 이어서 `scripts/security/run-all.sh 05 15`(sudo 없이)로 결과 반영
2. `sudo bash deploy/upgrade.sh dist/itoc-0.1.0-dev.tar.gz` — 첫 실제 업그레이드(백업 → 마이그레이션 → 전환, 실패하면 자동 복귀). 그 뒤 `scripts/security/run-all.sh 06 08`
3. Windows에 사내 CA 인증서를 설치했는지 확인

## 다음 작업
1. 사용자 실행 결과 반영: root-checks, 첫 업그레이드, `run-all.sh 06 08`
2. Phase 7: 부하 시험, 기능 전수 실측, 사용자 안내서, `v1.0.0`
