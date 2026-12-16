#!/usr/bin/env bash
# IT Operations Center — 개발 환경 점검 스크립트 (sudo 불필요)
set -u
export PATH="/usr/local/bin:/usr/bin:/bin:/usr/sbin:/snap/bin:$PATH"
pass=0; fail=0
ok()  { echo "✅ $1"; pass=$((pass+1)); }
ng()  { echo "❌ $1"; fail=$((fail+1)); }
chk() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else ng "$name"; fi; }

[ -f .env ] && set -a && . ./.env && set +a

chk "Ubuntu 22.04"            grep -q '22.04' /etc/os-release
chk "시간대 Asia/Seoul"        bash -c "timedatectl show -p Timezone --value | grep -q Asia/Seoul"
chk "git"                     git --version
node_major=$(node -v 2>/dev/null | sed 's/v\([0-9]*\).*/\1/')
if [ -n "${node_major}" ] && [ "${node_major}" -ge 24 ]; then ok "Node.js $(node -v)"; else ng "Node.js 24+ 필요"; fi
chk "pnpm"                    pnpm -v
pgv=$(psql --version 2>/dev/null | grep -o '[0-9]\+' | head -1)
if [ "${pgv:-0}" -ge 16 ]; then ok "psql ${pgv}"; else ng "PostgreSQL 16+ 클라이언트"; fi
chk "postgresql 서비스 실행"    systemctl is-active --quiet postgresql
if [ -n "${DATABASE_OWNER_URL:-}" ]; then
  chk "DB 접속(itoc, owner)"   psql "$DATABASE_OWNER_URL" -tAc 'select 1'
  chk "확장 btree_gist/pg_trgm/citext" bash -c "[ \$(psql '$DATABASE_OWNER_URL' -tAc \"select count(*) from pg_extension where extname in ('btree_gist','pg_trgm','citext')\") = 3 ]"
else ng ".env 의 DATABASE_OWNER_URL 없음"; fi
if [ -n "${TEST_DATABASE_URL:-}" ]; then chk "DB 접속(itoc_test)" psql "$TEST_DATABASE_URL" -tAc 'select 1'; else ng ".env 의 TEST_DATABASE_URL 없음"; fi
chk "한글 폰트 Noto CJK"       bash -c "fc-list | grep -qi 'Noto Sans CJK'"
chk "nginx 설치"              bash -c "command -v nginx || test -x /usr/sbin/nginx"
chk "k6"                      k6 version
chk "Claude CLI"              claude --version
avail_gb=$(df -BG --output=avail "$HOME" | tail -1 | tr -dc '0-9')
if [ "${avail_gb:-0}" -ge 10 ]; then ok "디스크 여유 ${avail_gb}GB"; else ng "디스크 여유 10GB 이상 필요 (현재 ${avail_gb}GB)"; fi
# free는 한국어 로케일에서 "Mem:" 대신 "메모리:"로 출력되므로 /proc/meminfo를 직접 읽는다
mem_mb=$(awk '/^MemTotal:/{print int($2/1024)}' /proc/meminfo)
if [ "${mem_mb:-0}" -ge 3500 ]; then ok "RAM ${mem_mb}MB"; else ng "RAM 4GB 이상 권장 (현재 ${mem_mb}MB)"; fi
chk "CLAUDE.md 존재"          test -f CLAUDE.md
chk "docs/DESIGN.md 존재"     test -f docs/DESIGN.md

echo "-----"; echo "통과 ${pass} / 실패 ${fail}"
[ "$fail" -eq 0 ]
