#!/usr/bin/env bash
# 빌드한 화면을 운영 nginx 설정(HTTPS·CSP) 그대로 띄운다. E2E와 UI 감사가 쓴다. sudo가 필요 없다.
# 사용법: scripts/preview-nginx.sh <HTTPS 포트> <API 포트>
# RATE_LIMIT_OFF=true이면 주소별 제한을 뺀다. 부하 시험과 동적 점검은 한 주소에서 보내므로 그때만 쓴다.
set -euo pipefail
cd "$(dirname "$0")/.."
root=$PWD
dir=$root/.data/preview
mkdir -p "$dir/opt/itoc" "$dir/tmp"
ITOC_PREFIX=$dir bash deploy/make-cert.sh

{
  echo "pid $dir/nginx.pid; error_log stderr warn; events {} http {"
  echo "include /etc/nginx/mime.types; access_log off; gzip on;"
  for kind in client_body proxy fastcgi uwsgi scgi; do echo "${kind}_temp_path $dir/tmp/$kind;"; done
  # 80 포트 서버는 빼고, 포트와 경로만 바꾼다.
  sed -e '/^    listen 80 /,/^}/d' deploy/nginx/itoc.conf | sed -e '0,/^server {/{/^server {/d}' \
    ${RATE_LIMIT_OFF:+-e '/^ *limit_\(req\|conn\) /d'} \
    -e "s#listen 443 #listen 127.0.0.1:$1 #" -e '/listen \[::\]/d' -e '/_log /d' \
    -e "s#/etc/itoc/tls#$dir/etc/itoc/tls#" -e "s#/opt/itoc/current#$root#" \
    -e "s#127.0.0.1:3000#127.0.0.1:$2#"
  echo "}"
} >"$dir/nginx.conf"
exec nginx -p "$dir" -c "$dir/nginx.conf" -g 'daemon off;'
