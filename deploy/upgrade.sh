#!/usr/bin/env bash
# 새 릴리스로 바꾼다. 백업 → 마이그레이션 → 전환 → 상태 확인. 실패하면 이전 릴리스로 되돌린다.
# 사용법: sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

[ -f "${1:-}" ] || die "사용법: sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz"
OLD=$(readlink -f "$APP/current") || die "설치되어 있지 않습니다. deploy/install.sh를 쓰세요."
[ -d "$OLD" ] || die "현재 릴리스를 찾지 못했습니다: $OLD"

step "1/4 릴리스 검사"
unpack_release "$(readlink -f "$1")"
step "2/4 백업"
systemctl start itoc-backup
info "$(ls -1d "$BACKUPS"/2* | tail -1)"
step "3/4 마이그레이션"
migrate "$RELEASE"
step "4/4 전환"
if ! activate "$RELEASE"; then
  echo "✖ 새 릴리스가 정상이 아니어서 되돌립니다." >&2
  activate "$OLD" || die "되돌리지도 못했습니다. journalctl -u itoc-api -n 100을 확인하세요."
  die "이전 릴리스 $(basename "$OLD")로 되돌렸습니다. DB 마이그레이션은 되돌리지 않습니다(위 백업 참고)."
fi
link previous "$OLD"
chmod -R u=rwX,g=rX,o= "$VAR/attachments" # v1.1.0까지는 그룹(악성코드 검사)이 읽을 수 없게 저장했다.
echo "✔ $(basename "$OLD") → $(basename "$RELEASE")"
