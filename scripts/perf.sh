#!/usr/bin/env bash
# 동시 사용자 부하 시험. itoc_test를 초기화하고, 빌드한 화면을 운영 nginx 설정으로 띄워 k6로 잰다.
# 사용법: scripts/perf.sh [동시 사용자 수=10] [시간=2m]   (pnpm test·test:e2e·ui:audit와 동시에 실행하지 않는다)
set -euo pipefail
cd "$(dirname "$0")/.."
command -v k6 >/dev/null || { echo "k6가 필요합니다. scripts/setup-dev.sh가 설치합니다." >&2; exit 1; }
api=3100 web=5174
password=$(openssl rand -hex 12)
mkdir -p .data/perf
trap 'kill $(jobs -p) 2>/dev/null; wait' EXIT

[ -f apps/web/dist/index.html ] || pnpm --filter @itoc/web build
# 모든 사용자가 한 PC(IP)에서 접속하므로 IP당 횟수 제한은 끈다.
PORT=$api APP_HOST=127.0.0.1 COOKIE_SECURE=true RATE_LIMIT_OFF=true SEED_PASSWORD=$password \
  node apps/api/test/e2e-server.ts >.data/perf/api.log 2>&1 &
RATE_LIMIT_OFF=true scripts/preview-nginx.sh $web $api >.data/perf/nginx.log 2>&1 &
curl -fsk --retry 60 --retry-delay 1 --retry-all-errors -o /dev/null "https://localhost:$web/api/health"
BASE_URL=https://localhost:$web PASSWORD=$password VUS=${1:-10} DURATION=${2:-2m} \
  k6 run --no-usage-report --summary-export .data/perf/summary.json perf/load.js
echo "서버 오류(5xx) 기록: $(grep -c '"statusCode":5' .data/perf/api.log || true)건"
