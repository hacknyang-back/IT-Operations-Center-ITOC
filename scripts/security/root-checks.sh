#!/usr/bin/env bash
# root만 읽을 수 있는 것(운영 첨부, 백업)을 점검한다. 운영 데이터는 바꾸지 않는다.
# 사용법: sudo bash scripts/security/root-checks.sh  → 이어서 scripts/security/run-all.sh 05 15 (sudo 없이)
#
# 악성코드 검사기는 사용자 폴더의 파일이 아니라 root가 Ubuntu 저장소(서명 확인)에서 직접 받은 패키지를 쓰고,
# 운영 서비스 계정이 아닌 일회용 계정으로, 네트워크 없이, 첨부 폴더를 읽기만 하며 실행한다.
set -Eeuo pipefail
trap 'echo "❌ 실패: 줄 $LINENO — $BASH_COMMAND" >&2' ERR
[ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] || { echo "sudo로 실행하세요: sudo bash $0" >&2; exit 1; }
repo=$(cd "$(dirname "$(readlink -f "$0")")/../.." && pwd)
user_home=$(getent passwd "$SUDO_USER" | cut -d: -f6)
signatures=$user_home/.local/share/itoc-security/clamav/db
[ -d "$signatures" ] || { echo "바이러스 서명이 없습니다. 먼저 실행하세요: scripts/security/run-all.sh 05" >&2; exit 1; }
as_user() { runuser -u "$SUDO_USER" -- "$@"; }
# 중간에 실패하면 지난번 통과가 이번 결과로 쓰이지 않게 먼저 지운다.
as_user rm -f "$repo/.data/security/root-checks.json"

# DynamicUser는 /tmp·/var/tmp를 비공개로 바꾸므로 그 밖의, root만 쓸 수 있는 디스크 폴더를 쓴다.
work=$(mktemp -d /var/cache/itoc-scan.XXXXXX)
trap 'rm -rf "$work"' EXIT
chmod 755 "$work"
(
  cd "$work"
  packages=(clamav clamav-base clamav-freshclam $(LC_ALL=C apt-cache depends clamav | sed -n 's/^ *Depends: \(libclamav[0-9]*\)$/\1/p'))
  apt-get download -qq "${packages[@]}"
  for deb in ./*.deb; do dpkg-deb -x "$deb" out; done
)
# 사용자 폴더의 파일을 root가 따라가지 않도록 사용자 권한으로 읽고, 공식 서명 세 개만 받는다.
mkdir "$work/db"
for name in main daily bytecode; do
  file=$(as_user bash -c 'ls "$1"/"$2".c[lv]d 2>/dev/null | head -1' _ "$signatures" "$name")
  [ -n "$file" ] || { echo "$name 서명이 없습니다. 먼저 실행하세요: scripts/security/run-all.sh 05" >&2; exit 1; }
  as_user cat "$file" >"$work/db/$(basename "$file")"
done
chown -R root:root "$work"
chmod -R a+rX "$work"
# 읽을 수 있어야 검사할 수 있다. 검사한 수가 모자라면 통과로 세지 않는다.
files=$(find /var/lib/itoc/attachments -type f -size +0 | wc -l)

scan=0
out=$(systemd-run --quiet --wait --pipe --collect \
  -p DynamicUser=yes -p SupplementaryGroups=itoc \
  -p PrivateNetwork=yes -p NoNewPrivileges=yes -p ProtectSystem=strict -p ProtectHome=yes -p ProtectProc=invisible \
  -p ReadOnlyPaths=/var/lib/itoc/attachments -p CapabilityBoundingSet= \
  -E LD_LIBRARY_PATH="$work/out/usr/lib/x86_64-linux-gnu" -E CVD_CERTS_DIR="$work/out/etc/clamav/certs" \
  "$work/out/usr/bin/clamscan" --database="$work/db" --official-db-only=yes --recursive --infected --max-filesize=100M --alert-exceeds-max=yes --alert-encrypted=yes /var/lib/itoc/attachments) || scan=$?
[ "$scan" -le 1 ] || { echo "$out"; echo "ClamAV 실행 오류($scan)" >&2; exit 1; }
field() { sed -n "s/^$1: *//p" <<<"$out"; }
scanned=$(field 'Scanned files') infected=$(field 'Infected files')
[[ $scanned =~ ^[0-9]+$ && $infected =~ ^[0-9]+$ ]] || { echo "$out"; echo "ClamAV 결과를 읽지 못했습니다." >&2; exit 1; }
# 암호가 걸렸거나 한도를 넘어 속을 다 보지 못한 파일은 감염으로 세지 않고 따로 알린다.
unchecked=$(grep -cE ': Heuristics\.(Encrypted|Limits\.Exceeded)[^ ]* FOUND$' <<<"$out" || true)
infected=$((infected - unchecked))
[ "$scanned" -ge "$files" ] || { echo "첨부 $files개 중 $scanned개만 검사했습니다(읽지 못한 파일이 있음)." >&2; exit 1; }

last=$(find /var/backups/itoc -maxdepth 1 -type d -name '2*' | sort | tail -1)
[ -n "$last" ] || { echo "백업이 없습니다." >&2; exit 1; }
loose=$(find /var/backups/itoc /etc/itoc -type f \( -perm /077 -a ! -name '*.crt' -a ! -name '*.srl' -o ! -user root \) | wc -l)
restored=0
bash /opt/itoc/current/deploy/restore.sh "$last" itoc_restore_check || restored=$?

# 사용자 폴더에는 root가 아니라 사용자 권한으로 쓴다(링크로 다른 곳을 덮어쓰지 못하게).
result=$(mktemp)
cat >"$result" <<JSON
{
  "at": "$(date -u +%FT%TZ)",
  "installed": "$(sed -n 's/^ITOC_COMMIT=//p' /opt/itoc/current/release.env)",
  "attachments": { "files": $files, "scanned": $scanned, "infected": $infected, "unchecked": $unchecked },
  "backup": { "ageHours": $((($(date +%s) - $(stat -c %Y "$last")) / 3600)), "looseFiles": $loose, "restoreExit": $restored }
}
JSON
chmod 644 "$result"
as_user mkdir -p "$repo/.data/security"
as_user tee "$repo/.data/security/root-checks.json" <"$result" >/dev/null
rm -f "$result"
cat "$repo/.data/security/root-checks.json"
echo "✔ 이어서 실행하세요(sudo 없이): scripts/security/run-all.sh 05 15"
