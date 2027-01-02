# shellcheck shell=bash
# deploy/ 스크립트가 함께 쓰는 함수. 직접 실행하지 않는다.
set -Eeuo pipefail
trap 'echo "❌ 실패: ${BASH_SOURCE[0]##*/}:$LINENO — $BASH_COMMAND" >&2' ERR
umask 022

# 예행(scripts/release/rehearse.sh)에서만 쓴다. 실제 설치에서는 비어 있어야 한다.
PREFIX="${ITOC_PREFIX:-}"
APP=$PREFIX/opt/itoc
ETC=$PREFIX/etc/itoc
VAR=$PREFIX/var/lib/itoc
BACKUPS=$PREFIX/var/backups/itoc
UNITS=$PREFIX/etc/systemd/system
NGINX=$PREFIX/etc/nginx
BIN=$PREFIX/usr/local/bin
# 예행은 운영 API(3000)와 겹치지 않는 포트를 쓴다. 운영 응답을 예행의 성공으로 잘못 볼 수 없다.
API_PORT=${PREFIX:+3900}
API_PORT=${API_PORT:-3000}

step() { printf '\n━━━ %s ━━━\n' "$*"; }
info() { printf '  • %s\n' "$*"; }
die() { printf '✖ %s\n' "$*" >&2; exit 1; }

[ -n "$PREFIX" ] || [ "$(id -u)" -eq 0 ] || die "sudo로 실행하세요: sudo bash $0"

# 비밀번호는 명령줄에 쓰지 않는다(ps로 다른 사용자에게 보인다). 환경변수나 표준 입력으로 넘긴다.
psql_admin() { (cd / && runuser -u postgres -- psql -X -v ON_ERROR_STOP=1 -qtA "$@"); }
db_owner() { psql_admin -c "select pg_get_userbyid(datdba) from pg_database where datname = '$1'"; }

# 운영 데이터를 담는 DB. 개발 계정(itoc_owner, itoc_app)은 접속할 수 없다.
create_prod_db() {
  psql_admin <<SQL
CREATE DATABASE $1 OWNER itoc_prod_owner ENCODING 'UTF8' TEMPLATE template0;
REVOKE ALL ON DATABASE $1 FROM PUBLIC;
GRANT CONNECT ON DATABASE $1 TO itoc_prod_app, itoc_backup;
SQL
}

# 표마다 '이름<탭>행 수'. 백업과 복원 확인이 같은 쿼리를 쓴다.
# shellcheck disable=SC2034
ROW_COUNTS="select schemaname || '.' || tablename || E'\t' || (xpath('/row/n/text()', query_to_xml(format('select count(*) as n from %I.%I', schemaname, tablename), false, true, '')))[1]::text from pg_tables where schemaname in ('public', 'drizzle') order by 1"

release_commit() { sed -n 's/^ITOC_COMMIT=//p' "$1/release.env"; }

# 묶음을 검사하고 releases/<커밋>에 푼다. 결과 경로는 RELEASE에 담는다.
unpack_release() {
  local tarball=$1 tmp sha
  [ -f "$(dirname "$tarball")/SHA256SUMS" ] || die "SHA256SUMS가 묶음과 같은 폴더에 없습니다."
  (cd "$(dirname "$tarball")" && grep -F "  $(basename "$tarball")" SHA256SUMS | sha256sum --check --strict)
  mkdir -p "$APP/releases"
  tmp=$(mktemp -d "$APP/releases/.new.XXXXXX")
  tar -xzf "$tarball" -C "$tmp" --strip-components=1 --no-same-owner
  (cd "$tmp" && sha256sum --check --quiet --strict SHA256SUMS)
  sha=$(release_commit "$tmp")
  [[ $sha =~ ^[0-9a-f]{7,40}$ ]] || die "묶음의 커밋을 읽지 못했습니다."
  RELEASE=$APP/releases/$sha
  if [ "$(readlink -f "$APP/current" || true)" = "$RELEASE" ]; then
    rm -rf "$tmp"
    die "이미 실행 중인 버전입니다: $sha"
  fi
  chmod -R a+rX,go-w "$tmp" # itoc와 nginx가 읽고, root만 쓴다.
  chmod 755 "$tmp"
  rm -rf "$RELEASE"
  mv "$tmp" "$RELEASE"
  info "릴리스 $sha"
}

# DB 소유자 비밀번호가 필요한 릴리스 명령. itoc 계정으로 실행하면 API 프로세스가 /proc에서 비밀번호를 읽을 수 있어 root로 실행한다.
as_db_owner() { (set -a && . "$ETC/admin.env" && set +a && cd "$1" && shift && "$@"); }
migrate() { as_db_owner "$1" node apps/api/src/db/migrate.ts; }

link() { ln -sfn "releases/$(basename "$2")" "$APP/.$1.new" && mv -Tf "$APP/.$1.new" "$APP/$1"; }

wait_healthy() {
  local sha i
  sha=$(release_commit "$1")
  for i in $(seq 30); do
    if [[ $(curl -fsS --max-time 3 "http://127.0.0.1:$API_PORT/api/health" 2>/dev/null) == *"\"commit\":\"$sha\""* ]]; then
      info "상태 확인 성공: $sha"
      return 0
    fi
    sleep 1
  done
  echo "✖ 30초 안에 정상 응답이 없습니다. 로그: journalctl -u itoc-api -n 50" >&2
  return 1
}

# 릴리스를 켠다. `activate … || …`에서는 set -e가 듣지 않으므로 모두 &&로 잇는다.
activate() {
  local rel=$1
  install -d "$UNITS/itoc-.service.d" "$BIN" &&
    install -m 644 "$rel"/deploy/systemd/*.service "$rel"/deploy/systemd/*.timer "$UNITS/" &&
    install -m 644 "$rel"/deploy/systemd/itoc-.service.d/*.conf "$UNITS/itoc-.service.d/" &&
    install -m 644 "$rel/deploy/nginx/itoc.conf" "$NGINX/sites-available/itoc" &&
    ln -sfn ../sites-available/itoc "$NGINX/sites-enabled/itoc" &&
    ln -sfn /opt/itoc/current/deploy/itoc "$BIN/itoc" &&
    link current "$rel" &&
    nginx -t &&
    systemctl daemon-reload &&
    systemctl restart itoc-api &&
    systemctl reload-or-restart nginx &&
    wait_healthy "$rel"
}

# pg_dump와 같은 스냅샷 또는 복원 DB에서 얻은 목록을 압축 파일과 비교한다.
# 잘못된 첨부를 한 줄씩 적고 3으로 끝난다. 묶음을 끝까지 읽지 못했으면 2로 끝난다(check-attachments.py).
# shellcheck disable=SC2034
ATTACHMENT_ROWS="select id || E'\t' || storage_key || E'\t' || size_bytes || E'\t' || sha256 from attachments"
check_attachments() {
  local code
  zstd -dc -- "$1" | python3 -I "$HERE/check-attachments.py" "$2" || {
    code=("${PIPESTATUS[@]}")
    [ "${code[0]}" -eq 0 ] && [ "${code[1]}" -eq 3 ] && return 3
    return 2
  }
}

# 완전한 백업은 이름이 시각이고, 첨부 일부가 잘못된 백업은 incomplete-<시각>이다.
# 이름이 달라서 복원(latest), 점검, 보관 정리가 둘을 섞지 않는다. 이전 버전의 스크립트도 그렇다.
newest() { find "$BACKUPS" -maxdepth 1 -type d -name "$1" | sort | tail -1; }
# 마지막 완전한 백업보다 새로운 일부 실패 백업. 없으면 아무것도 적지 않는다.
newer_incomplete() {
  local bad good
  bad=$(newest 'incomplete-*') good=$(newest '2*')
  if [[ ${bad##*/incomplete-} > ${good##*/} ]]; then echo "$bad"; fi
}
# 잘못된 첨부의 목록. 일부 실패한 백업에만 있다.
FAILED=attachments-failed.tsv
show_failed() {
  awk -F'\t' 'NR <= 20 { printf "    첨부 %s번 (%s): %s\n", $1, $2, $3 } END { if (NR > 20) printf "    … 모두 %d개\n", NR }' "$1"
}
