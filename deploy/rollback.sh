#!/usr/bin/env bash
# 바로 전 릴리스로 돌아간다. 한 번 더 실행하면 다시 앞 릴리스로 간다. DB는 바꾸지 않는다.
# 사용법: sudo bash /opt/itoc/current/deploy/rollback.sh
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

NOW=$(readlink -f "$APP/current") || die "설치되어 있지 않습니다."
PREV=$(readlink -f "$APP/previous") || die "이전 릴리스가 없습니다."
[ -d "$PREV" ] || die "이전 릴리스가 없습니다."
activate "$PREV" || die "이전 릴리스도 정상이 아닙니다. journalctl -u itoc-api -n 100을 확인하세요."
link previous "$NOW"
echo "✔ $(basename "$NOW") → $(basename "$PREV")
  DB까지 되돌려야 하면 docs/OPERATIONS.md의 '백업으로 되돌리기'를 따르세요."
