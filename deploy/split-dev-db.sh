#!/usr/bin/env bash
# 개발 DB의 이름을 itoc → itoc_dev로 바꾸고 .env를 맞춘다. 데이터는 지우지 않는다. 다시 실행해도 안전하다.
# 사용법: sudo bash deploy/split-dev-db.sh
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

ENV_FILE=$(dirname "$HERE")/.env
[ -f "$ENV_FILE" ] || die "$ENV_FILE 가 없습니다."

dev=$(db_owner itoc_dev)
old=$(db_owner itoc)
if [ -n "$dev" ]; then
  # 둘 다 개발용이면 어느 쪽이 진짜인지 알 수 없다. 운영 DB(itoc_prod_owner 소유)는 건드리지 않는다.
  [ "$old" != itoc_owner ] || die "itoc_dev와 개발용 itoc가 둘 다 있습니다. 직접 확인한 뒤 하나를 정리하세요."
  info "DB는 이미 분리되어 있습니다."
else
  [ "$old" = itoc_owner ] || die "개발 DB itoc(소유자 itoc_owner)가 없습니다. 아무것도 바꾸지 않았습니다."
  busy=$(psql_admin -F ' · ' -c "select pid, usename, application_name, client_addr from pg_stat_activity where datname = 'itoc'")
  [ -z "$busy" ] || die "itoc에 접속 중인 프로그램이 있습니다. pnpm dev 등을 끄고 다시 실행하세요.
$busy"
  before=$(psql_admin -d itoc -c 'select count(*) from tickets')
  psql_admin -c 'ALTER DATABASE itoc RENAME TO itoc_dev'
  info "itoc → itoc_dev (요청 ${before}건 → $(psql_admin -d itoc_dev -c 'select count(*) from tickets')건)"
fi

# 파일 소유자로 고쳐 소유자와 권한(600)을 유지한다. 값은 출력하지 않는다.
owner=$(stat -c %U "$ENV_FILE")
runuser -u "$owner" -- sed -i -E 's#^(DATABASE_(OWNER_)?URL=.*)/itoc$#\1/itoc_dev#' "$ENV_FILE"
[ "$(grep -cE '^DATABASE_(OWNER_)?URL=.*/itoc_dev$' "$ENV_FILE")" = 2 ] ||
  die ".env의 DATABASE_URL과 DATABASE_OWNER_URL을 확인하세요. 둘 다 /itoc_dev로 끝나야 합니다."
info ".env가 itoc_dev를 가리킵니다."
echo "✔ 개발 DB 분리 완료"
