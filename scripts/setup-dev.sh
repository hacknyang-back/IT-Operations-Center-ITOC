#!/usr/bin/env bash
# =============================================================================
# IT Operations Center — Ubuntu 22.04 개발 환경 일괄 설치 스크립트
#   SETUP_CHECKLIST 1~6단계 + .env 생성(랜덤 비밀번호)을 한 번에 처리한다.
#   여러 번 실행해도 안전하다(이미 된 단계는 건너뛰고, .env의 기존 값은 유지).
#
# 사용법:   cd ~/itoc && sudo bash scripts/setup-dev.sh
# 옵션:     PROJECT_DIR=/home/guru/itoc  DEV_USER=guru  NODE_MAJOR=26  PG_MAJOR=18
# 로그:     /var/log/itoc-setup.log
# 하지 않는 일: hostname 변경, 운영용 itoc 사용자/디렉터리(7단계), nginx 사이트 설정, 인증서
# =============================================================================
set -Eeuo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "sudo로 실행하세요:  sudo bash $0" >&2; exit 1
fi

DEV_USER="${DEV_USER:-${SUDO_USER:-}}"
if [ -z "$DEV_USER" ] || [ "$DEV_USER" = "root" ]; then
  echo "개발 사용자를 알 수 없습니다. 예: sudo DEV_USER=guru bash $0" >&2; exit 1
fi
DEV_HOME="$(getent passwd "$DEV_USER" | cut -d: -f6)"
PROJECT_DIR="${PROJECT_DIR:-$DEV_HOME/itoc}"
NODE_MAJOR="${NODE_MAJOR:-26}"
PG_MAJOR="${PG_MAJOR:-18}"
ENV_FILE="$PROJECT_DIR/.env"
LOG=/var/log/itoc-setup.log
export DEBIAN_FRONTEND=noninteractive

exec > >(tee -a "$LOG") 2>&1
trap 'echo; echo "❌ 실패: ${BASH_SOURCE[0]}:${LINENO} — $BASH_COMMAND"; echo "   로그: $LOG"; exit 1' ERR

step() { echo; echo "━━━ $* ━━━"; }
info() { echo "  • $*"; }
as_user() { sudo -u "$DEV_USER" -H bash -c "$*"; }

echo "=== itoc setup $(date '+%F %T') — 사용자 $DEV_USER, 프로젝트 $PROJECT_DIR ==="
[ -d "$PROJECT_DIR" ] || { echo "프로젝트 폴더 $PROJECT_DIR 가 없습니다." >&2; exit 1; }

# ---------------------------------------------------------------------------
step "1/7 기본 패키지·시간대·로케일"
apt-get update -y
apt-get install -y build-essential git curl wget ca-certificates gnupg lsb-release \
  unzip zip zstd jq htop sysstat net-tools ufw openssl language-pack-ko
if [ "$(timedatectl show -p Timezone --value)" != "Asia/Seoul" ]; then
  timedatectl set-timezone Asia/Seoul; info "시간대 → Asia/Seoul"
else info "시간대 이미 Asia/Seoul"; fi
locale -a 2>/dev/null | grep -qi '^ko_KR.utf8$' || locale-gen ko_KR.UTF-8
systemctl is-active --quiet open-vm-tools 2>/dev/null || apt-get install -y open-vm-tools || true

# ---------------------------------------------------------------------------
step "2/7 Node.js ${NODE_MAJOR} LTS + pnpm"
cur_node=$(node -v 2>/dev/null | sed -E 's/^v([0-9]+).*/\1/' || true)
if [ -n "${cur_node:-}" ] && [ "$cur_node" -ge 24 ]; then
  info "Node $(node -v) 이미 설치됨 — 건너뜀"
else
  if curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" -o /tmp/nodesource_setup.sh; then
    bash /tmp/nodesource_setup.sh
  else
    info "Node ${NODE_MAJOR} 저장소를 찾지 못해 Node 24 LTS로 진행"
    curl -fsSL https://deb.nodesource.com/setup_24.x -o /tmp/nodesource_setup.sh
    bash /tmp/nodesource_setup.sh
  fi
  apt-get install -y nodejs
  info "설치됨: $(node -v)"
fi
if ! command -v pnpm >/dev/null 2>&1; then
  npm install -g pnpm   # Node 25+는 corepack 미포함
fi
info "pnpm $(pnpm -v)"

# ---------------------------------------------------------------------------
step "3/7 PostgreSQL ${PG_MAJOR} (PGDG 공식 저장소)"
if [ ! -f /etc/apt/sources.list.d/pgdg.list ]; then
  install -d /usr/share/postgresql-common/pgdg
  curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
    https://www.postgresql.org/media/keys/ACCC4CF8.asc
  echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt $(lsb_release -cs)-pgdg main" \
    > /etc/apt/sources.list.d/pgdg.list
  apt-get update -y
fi
dpkg -s "postgresql-${PG_MAJOR}" >/dev/null 2>&1 || apt-get install -y "postgresql-${PG_MAJOR}"
systemctl enable --now postgresql
# 클러스터가 여러 개면(예: 14와 18) 18 클러스터 포트를 확인
PG_PORT=$(pg_lsclusters -h 2>/dev/null | awk -v v="$PG_MAJOR" '$1==v {print $3; exit}')
PG_PORT="${PG_PORT:-5432}"
info "PostgreSQL ${PG_MAJOR} 포트 ${PG_PORT}"
pg_ctlcluster "$PG_MAJOR" main status >/dev/null 2>&1 || pg_ctlcluster "$PG_MAJOR" main start

# ---------------------------------------------------------------------------
step "4/7 DB 계정·DB·확장 + .env"
install -d -o "$DEV_USER" -g "$DEV_USER" -m 755 "$PROJECT_DIR"
[ -f "$ENV_FILE" ] || install -o "$DEV_USER" -g "$DEV_USER" -m 600 /dev/null "$ENV_FILE"

env_get() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2- || true; }
env_set_if_missing() {   # 기존 값은 절대 덮어쓰지 않는다
  if ! grep -qE "^$1=" "$ENV_FILE"; then echo "$1=$2" >> "$ENV_FILE"; info ".env에 $1 추가"; fi
}
# 기존 .env의 비밀번호를 재사용, 없으면 새로 생성 (URL에 안전한 hex)
pw_from_url() { sed -nE 's#^postgresql://[^:]+:([^@]+)@.*#\1#p' <<<"$1"; }
OWNER_PW="$(pw_from_url "$(env_get DATABASE_OWNER_URL)")"; OWNER_PW="${OWNER_PW:-$(openssl rand -hex 16)}"
APP_PW="$(pw_from_url "$(env_get DATABASE_URL)")";         APP_PW="${APP_PW:-$(openssl rand -hex 16)}"

psql_su() { sudo -u postgres psql -p "$PG_PORT" -v ON_ERROR_STOP=1 -qtA "$@"; }
for role in itoc_owner itoc_app; do
  [ "$(psql_su -c "select 1 from pg_roles where rolname='$role'")" = "1" ] || psql_su -c "CREATE ROLE $role LOGIN"
done
psql_su -c "ALTER ROLE itoc_owner WITH LOGIN PASSWORD '$OWNER_PW'"
psql_su -c "ALTER ROLE itoc_app   WITH LOGIN PASSWORD '$APP_PW'"

if [ "$(psql_su -c "select pg_get_userbyid(datdba) from pg_database where datname='itoc'")" = "itoc_owner" ]; then
  echo "개발 DB 이름이 아직 itoc입니다. 먼저 실행하세요: sudo bash deploy/split-dev-db.sh" >&2; exit 1
fi
for db in itoc_dev itoc_test; do
  if [ "$(psql_su -c "select 1 from pg_database where datname='$db'")" != "1" ]; then
    psql_su -c "CREATE DATABASE $db OWNER itoc_owner ENCODING 'UTF8' TEMPLATE template0"
    info "DB $db 생성"
  fi
  psql_su -d "$db" -c "CREATE EXTENSION IF NOT EXISTS btree_gist; CREATE EXTENSION IF NOT EXISTS pg_trgm; CREATE EXTENSION IF NOT EXISTS citext;"
  psql_su -d "$db" -c "GRANT CONNECT ON DATABASE $db TO itoc_app; GRANT USAGE ON SCHEMA public TO itoc_app;"
  psql_su -d "$db" -c "ALTER DEFAULT PRIVILEGES FOR ROLE itoc_owner IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO itoc_app;"
  psql_su -d "$db" -c "ALTER DEFAULT PRIVILEGES FOR ROLE itoc_owner IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO itoc_app;"
done
info "DB 계정 itoc_owner(마이그레이션) / itoc_app(런타임) 준비 완료"

env_set_if_missing DATABASE_URL        "postgresql://itoc_app:${APP_PW}@localhost:${PG_PORT}/itoc_dev"
env_set_if_missing DATABASE_OWNER_URL  "postgresql://itoc_owner:${OWNER_PW}@localhost:${PG_PORT}/itoc_dev"
env_set_if_missing TEST_DATABASE_URL   "postgresql://itoc_owner:${OWNER_PW}@localhost:${PG_PORT}/itoc_test"
env_set_if_missing SESSION_SECRET      "$(openssl rand -hex 32)"
env_set_if_missing ATTACHMENT_DIR      "$PROJECT_DIR/.data/attachments"
env_set_if_missing TZ                  "Asia/Seoul"
env_set_if_missing APP_HOST            "0.0.0.0"
env_set_if_missing PUBLIC_URL          "https://$(hostname -I | awk '{print $1}')"
chown "$DEV_USER:$DEV_USER" "$ENV_FILE"; chmod 600 "$ENV_FILE"
install -d -o "$DEV_USER" -g "$DEV_USER" -m 750 "$PROJECT_DIR/.data" "$PROJECT_DIR/.data/attachments"
# .gitignore에 비밀·데이터 제외
GI="$PROJECT_DIR/.gitignore"; [ -f "$GI" ] || install -o "$DEV_USER" -g "$DEV_USER" -m 644 /dev/null "$GI"
for p in .env .data/ node_modules/ dist/ "*.log"; do grep -qxF "$p" "$GI" || echo "$p" >> "$GI"; done
chown "$DEV_USER:$DEV_USER" "$GI"

# 접속 검증
psql "postgresql://itoc_owner:${OWNER_PW}@localhost:${PG_PORT}/itoc_dev" -qtAc 'select 1' >/dev/null && info "owner 접속 OK"
psql "postgresql://itoc_app:${APP_PW}@localhost:${PG_PORT}/itoc_dev"     -qtAc 'select 1' >/dev/null && info "app 접속 OK"

# ---------------------------------------------------------------------------
step "5/7 한글 폰트 + Playwright 시스템 의존성"
apt-get install -y fonts-noto-cjk fonts-nanum
fc-cache -f >/dev/null
if [ ! -f /var/lib/itoc-setup/playwright-deps.done ]; then
  npx -y playwright@latest install-deps chromium
  install -d /var/lib/itoc-setup && touch /var/lib/itoc-setup/playwright-deps.done
else info "Playwright 의존성 이미 설치됨"; fi

# ---------------------------------------------------------------------------
step "6/7 nginx + 방화벽(ufw)"
dpkg -s nginx >/dev/null 2>&1 || apt-get install -y nginx
systemctl enable --now nginx
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp  >/dev/null
ufw allow 443/tcp >/dev/null
# 개발 중 Windows 브라우저에서 Vite 접속용. API는 Vite가 전달하므로 열지 않는다.
ufw allow 5173/tcp comment 'itoc dev web' >/dev/null
ufw --force enable >/dev/null
info "ufw: 22, 80, 443, 5173(dev) 허용"

# ---------------------------------------------------------------------------
step "7/7 k6 (부하 시험)"
if command -v k6 >/dev/null 2>&1; then info "k6 이미 설치됨"
elif command -v snap >/dev/null 2>&1 && snap install k6; then info "k6 설치(snap)"
else
  # snap이 없으면 GitHub 릴리스 바이너리
  ver=$(curl -fsSL https://api.github.com/repos/grafana/k6/releases/latest | jq -r .tag_name)
  curl -fsSL "https://github.com/grafana/k6/releases/download/${ver}/k6-${ver}-linux-amd64.tar.gz" | tar -xz -C /tmp
  install -m 755 "/tmp/k6-${ver}-linux-amd64/k6" /usr/local/bin/k6
  info "k6 ${ver} 설치(바이너리)"
fi

# ---------------------------------------------------------------------------
step "추가: GitHub CLI + Git 저장소 연결"
GIT_REMOTE="${GIT_REMOTE:-https://github.com/hacknyang-back/IT-Operations-Center-ITOC.git}"
if ! command -v gh >/dev/null 2>&1; then
  curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
    -o /usr/share/keyrings/githubcli-archive-keyring.gpg
  chmod go+r /usr/share/keyrings/githubcli-archive-keyring.gpg
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
    > /etc/apt/sources.list.d/github-cli.list
  apt-get update -y && apt-get install -y gh
fi
info "gh $(gh --version | head -1 | awk '{print $3}')"
as_user "cd '$PROJECT_DIR' && { [ -d .git ] || git init -b main -q; } \
  && git config init.defaultBranch main \
  && { git remote get-url origin >/dev/null 2>&1 || git remote add origin '$GIT_REMOTE'; }"
info "origin → $(as_user "cd '$PROJECT_DIR' && git remote get-url origin")"
# .env가 실수로 스테이징돼 있으면 제외
as_user "cd '$PROJECT_DIR' && git rm --cached -q .env 2>/dev/null || true"

# ---------------------------------------------------------------------------
trap - ERR
echo; echo "━━━ 완료. 환경 점검 실행 ━━━"
if [ -x "$PROJECT_DIR/scripts/check-env.sh" ] || [ -f "$PROJECT_DIR/scripts/check-env.sh" ]; then
  as_user "cd '$PROJECT_DIR' && hash -r && PATH=/usr/local/bin:/usr/bin:/bin:/snap/bin:\$PATH bash scripts/check-env.sh" || true
fi
cat <<EOF

다음 단계 (sudo 없이, $DEV_USER 계정으로)
  1) 새 터미널을 열거나 'hash -r' 후  cd $PROJECT_DIR && ./scripts/check-env.sh
  2) GitHub 로그인 (한 번만):
       gh auth login -h github.com -p https -w     # 표시된 코드를 Windows 브라우저 github.com/login/device 에 입력
       gh auth setup-git                            # git push가 gh 인증을 쓰도록
       git config --global user.name  "이름";  git config --global user.email "GitHub 이메일"
  3) 첫 커밋·푸시:
       cd $PROJECT_DIR && git status               # .env 가 목록에 없어야 함
       git add -A && git commit -m "chore: 개발 착수 키트(설계·프롬프트·세팅 스크립트)"
       git push -u origin main
  4) 전부 ✅이면 VMware 스냅샷 '01-dev-ready' 생성
  5) cd $PROJECT_DIR && claude   → README의 "Claude CLI로 이어서 개발하기" 참고
  * DB 비밀번호는 $ENV_FILE 에만 저장되어 있습니다 (권한 600).
  * 전체 로그: $LOG
EOF
