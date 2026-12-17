#!/usr/bin/env bash
# 보안 점검 15개 분야를 실행하고 화면(/trust, /security)과 docs/SECURITY_AND_TRUST.md를 만든다. sudo가 필요 없다.
# 사용법: scripts/security/run-all.sh          전부(1시간 안팎). itoc_test를 쓰므로 다른 테스트와 함께 실행하지 않는다.
#         scripts/security/run-all.sh 07 15    일부만. 나머지는 이전 결과를 두고, 그 뒤 코드가 바뀌었으면 RETEST NEEDED로 바꾼다.
#         scripts/security/run-all.sh report   점검 없이 결과 파일만 다시 만든다(docs/security/register.json을 고쳤을 때).
set -euo pipefail
cd "$(dirname "$0")/../.."
exec node scripts/security/run-all.ts "$@"
