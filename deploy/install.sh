#!/usr/bin/env bash
# 운영 새 설치. 중간에 실패하면 원인을 고치고 그대로 다시 실행한다. 설치한 뒤에는 upgrade.sh를 쓴다.
# 사용법: sudo bash deploy/install.sh dist/itoc-<버전>.tar.gz [--empty]
#   기본은 예시 데이터로 시작한다. --empty는 관리자 계정 하나만 있는 빈 상태로 시작한다.
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

[ -f "${1:-}" ] || die "사용법: sudo bash deploy/install.sh dist/itoc-<버전>.tar.gz [--empty]"
TARBALL=$(readlink -f "$1")
MODE=${2:-}
[ -z "$MODE" ] || [ "$MODE" = --empty ] || die "알 수 없는 옵션: $MODE"

step "1/8 사전 확인"
for tool in node nginx psql pg_dump openssl curl zstd python3; do
  command -v "$tool" >/dev/null || die "$tool 이(가) 없습니다. scripts/setup-dev.sh를 먼저 실행하세요."
done
[ "$(node -p 'process.versions.node.split(".")[0]')" -ge 26 ] || die "Node.js 26 이상이 필요합니다."
[ ! -e "$APP/current" ] || die "이미 설치되어 있습니다. deploy/upgrade.sh를 쓰세요."
owner=$(db_owner itoc)
[ -z "$owner" ] || [ "$owner" = itoc_prod_owner ] ||
  die "DB itoc가 아직 개발용입니다. 먼저 실행하세요: sudo bash deploy/split-dev-db.sh"
info "설치할 수 있습니다."

step "2/8 사용자와 폴더"
id itoc >/dev/null 2>&1 || useradd --system --home-dir /opt/itoc --shell /usr/sbin/nologin itoc
install -d -m 755 "$APP" "$APP/releases" "$VAR"
install -d -m 700 "$ETC" "$BACKUPS"
install -d -m 750 "$VAR/attachments"
chown itoc:itoc "$VAR/attachments"

step "3/8 비밀 값 ($ETC, root만 읽음)"
pg_port=$(psql_admin -c 'show port')
if [ ! -f "$ETC/admin.env" ]; then
  OWNER_PW=$(openssl rand -hex 24) APP_PW=$(openssl rand -hex 24) BACKUP_PW=$(openssl rand -hex 24)
  (
    umask 077
    cat >"$ETC/itoc.env" <<ENV
DATABASE_URL=postgresql://itoc_prod_app:$APP_PW@localhost:$pg_port/itoc
SESSION_SECRET=$(openssl rand -hex 32)
ATTACHMENT_DIR=$VAR/attachments
ENV
    cat >"$ETC/backup.env" <<ENV
PGHOST=localhost
PGPORT=$pg_port
PGUSER=itoc_backup
PGPASSWORD=$BACKUP_PW
PGDATABASE=itoc
ENV
    # 마지막에 한 번에 만든다. 이 파일이 있으면 앞의 두 파일도 있다.
    cat >"$ETC/admin.env.new" <<ENV
DATABASE_OWNER_URL=postgresql://itoc_prod_owner:$OWNER_PW@localhost:$pg_port/itoc
OWNER_PW=$OWNER_PW
APP_PW=$APP_PW
BACKUP_PW=$BACKUP_PW
ENV
    mv "$ETC/admin.env.new" "$ETC/admin.env"
  )
  info "새로 만들었습니다."
else
  info "이전에 만든 값을 씁니다."
fi
# 계정마다 최초 비밀번호가 다르다. 다시 실행하면 없는 것만 채운다.
accounts=(ADMIN)
[ "$MODE" = --empty ] || accounts+=(LEAD AGENT01 AGENT02 AGENT03 AGENT04)
for account in "${accounts[@]}"; do
  grep -q "^${account}_PASSWORD=" "$ETC/admin.env" || echo "${account}_PASSWORD=$(openssl rand -hex 8)" >>"$ETC/admin.env"
done

step "4/8 운영 DB와 계정"
(
  set -a && . "$ETC/admin.env" && set +a
  psql_admin <<'SQL'
\getenv owner_pw OWNER_PW
\getenv app_pw APP_PW
\getenv backup_pw BACKUP_PW
SELECT format('CREATE ROLE %I NOLOGIN', r)
  FROM unnest(ARRAY['itoc_app', 'itoc_prod_owner', 'itoc_prod_app', 'itoc_backup']) r
 WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = r) \gexec
ALTER ROLE itoc_prod_owner LOGIN PASSWORD :'owner_pw';
ALTER ROLE itoc_prod_app LOGIN PASSWORD :'app_pw';
ALTER ROLE itoc_backup LOGIN PASSWORD :'backup_pw';
-- 마이그레이션이 itoc_app에 주는 권한을 물려받는다(DESIGN.md 6.8).
GRANT itoc_app TO itoc_prod_app;
GRANT pg_read_all_data TO itoc_backup;
SQL
)
[ -n "$owner" ] || create_prod_db itoc
info "DB itoc 준비"

step "5/8 인증서"
bash "$HERE/make-cert.sh"

step "6/8 릴리스와 데이터"
unpack_release "$TARBALL"
migrate "$RELEASE"
if [ "$(psql_admin -d itoc -c 'select count(*) from users')" = 0 ]; then
  as_db_owner "$RELEASE" node apps/api/src/db/first-install.ts $MODE
else
  info "이미 데이터가 있어 그대로 둡니다."
fi

step "7/8 서비스"
# 기본 사이트가 80 포트의 default_server를 차지한다. 원본은 sites-available에 남는다.
if [ -L "$NGINX/sites-enabled/default" ]; then rm "$NGINX/sites-enabled/default"; fi
if ! { activate "$RELEASE" && systemctl enable nginx itoc-api itoc-backup.timer && systemctl start itoc-backup.timer; }; then
  rm -f "$APP/current" # 다시 실행할 수 있게 한다.
  die "서비스를 시작하지 못했습니다. 원인을 고치고 같은 명령을 다시 실행하세요."
fi
if command -v ufw >/dev/null; then
  # 규칙만 바꾸고 방화벽을 켜거나 끄지 않는다. 운영 API(3000)는 nginx로만 접속한다.
  ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
  ufw delete allow 3000/tcp >/dev/null || true
fi

step "8/8 첫 백업과 복원 시험"
systemctl start itoc-backup
bash "$RELEASE/deploy/restore.sh" latest itoc_restore_check
"$RELEASE/deploy/itoc" doctor || true

cat <<MSG

✔ 설치를 마쳤습니다.
  접속:        https://$(hostname -I | awk '{print $1}')
  최초 비밀번호(첫 로그인에서 바꿔야 함): sudo grep _PASSWORD $ETC/admin.env
               계정마다 다르다. admin은 ADMIN_PASSWORD, lead는 LEAD_PASSWORD, agent01은 AGENT01_PASSWORD
  CA 인증서:   $APP/itoc-ca.crt → Windows에 설치하는 방법은 docs/OPERATIONS.md
MSG
