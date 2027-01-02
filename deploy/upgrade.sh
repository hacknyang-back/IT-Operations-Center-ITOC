#!/usr/bin/env bash
# 새 릴리스로 바꾼다. 백업 → 마이그레이션 → 전환 → 상태 확인. 실패하면 이전 릴리스로 되돌린다.
# 사용법: sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz [--accept-incomplete incomplete-<시각>]
#   백업이 일부 실패하면 멈춘다. 잘못된 첨부를 확인했고 그대로 진행하려면 그때 나온 백업 이름을 붙여 다시 실행한다(docs/OPERATIONS.md).
HERE=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)
. "$HERE/lib.sh"

[ -f "${1:-}" ] && { [ $# -eq 1 ] || { [ $# -eq 3 ] && [ "$2" = --accept-incomplete ]; }; } ||
  die "사용법: sudo bash deploy/upgrade.sh dist/itoc-<버전>.tar.gz [--accept-incomplete incomplete-<시각>]"
accepted=${3:-}
if [ $# -eq 3 ]; then
  [[ $accepted =~ ^incomplete-[0-9]{8}-[0-9]{6}$ ]] && [ -f "$BACKUPS/$accepted/$FAILED" ] || die "일부 실패한 백업이 없습니다: $accepted"
fi
OLD=$(readlink -f "$APP/current") || die "설치되어 있지 않습니다. deploy/install.sh를 쓰세요."
[ -d "$OLD" ] || die "현재 릴리스를 찾지 못했습니다: $OLD"

step "1/4 릴리스 검사"
command -v python3 >/dev/null || die "python3이 없습니다. 백업이 첨부를 확인할 때 씁니다."
unpack_release "$(readlink -f "$1")"
step "2/4 백업"
before=$(newest 'incomplete-*')
if systemctl start itoc-backup; then
  info "$(newest '2*')"
else
  bad=$(newest 'incomplete-*')
  [ "$bad" != "$before" ] || die "백업하지 못해 업그레이드를 멈췄습니다. 실행 중인 버전은 그대로입니다. 까닭: journalctl -u itoc-backup -n 30"
  info "백업 일부 실패: $bad"
  show_failed "$bad/$FAILED"
  [ -n "$accepted" ] || die "첨부가 잘못돼 업그레이드를 멈췄습니다. 실행 중인 버전은 그대로입니다.
  먼저 docs/OPERATIONS.md의 '백업이 일부 실패했을 때'대로 위의 첨부를 고치고 다시 실행하세요.
  고칠 수 없고 위의 첨부가 백업에 없어도 된다면: sudo bash deploy/upgrade.sh $1 --accept-incomplete $(basename "$bad")"
  cmp -s "$BACKUPS/$accepted/$FAILED" "$bad/$FAILED" ||
    die "잘못된 첨부가 $accepted 때와 달라 멈췄습니다. 실행 중인 버전은 그대로입니다. 위의 목록을 다시 확인하세요."
  (
    umask 077
    {
      echo "$(date '+%F %T %Z') · ${SUDO_USER:-$(id -un)} · 일부 실패한 백업으로 업그레이드 허락 · $(basename "$OLD") → $(basename "$RELEASE") · $(basename "$bad")"
      show_failed "$bad/$FAILED"
    } >>"$BACKUPS/accepted-incomplete.log"
  )
  info "확인한 첨부와 같아 진행합니다. 기록: $BACKUPS/accepted-incomplete.log"
fi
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
