#!/usr/bin/env bash
# root만 읽을 수 있는 것(운영 첨부, 백업)을 점검한다. 운영 데이터는 바꾸지 않는다.
# 사용법: sudo bash scripts/security/root-checks.sh  → 이어서 scripts/security/run-all.sh 05 15 (sudo 없이)
set -Eeuo pipefail
trap 'echo "❌ 실패: 줄 $LINENO — $BASH_COMMAND" >&2' ERR
[ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] || { echo "sudo로 실행하세요: sudo bash $0" >&2; exit 1; }
cd "$(dirname "$(readlink -f "$0")")/../.."
user_home=$(getent passwd "$SUDO_USER" | cut -d: -f6)
tools=$user_home/.local/share/itoc-security/clamav
[ -x "$tools/usr/bin/clamscan" ] && [ -d "$tools/db" ] ||
  { echo "ClamAV와 서명이 없습니다. 먼저 실행하세요: scripts/security/run-all.sh 05" >&2; exit 1; }

# 믿을 수 없는 파일을 root로 해석하지 않도록, 도구를 임시 폴더에 복사해 itoc 계정으로 검사한다.
work=$(mktemp -d /var/tmp/itoc-scan.XXXXXX)
trap 'rm -rf "$work"' EXIT
chmod 755 "$work"
cp -r "$tools/usr" "$tools/etc" "$tools/db" "$work/"
chmod -R a+rX "$work"
scan=0
out=$(cd / && runuser -u itoc -- env LD_LIBRARY_PATH="$work/usr/lib/x86_64-linux-gnu" CVD_CERTS_DIR="$work/etc/clamav/certs" \
  "$work/usr/bin/clamscan" --database="$work/db" --recursive --infected --max-filesize=100M /var/lib/itoc/attachments) || scan=$?
[ "$scan" -le 1 ] || { echo "$out"; echo "ClamAV 실행 오류($scan)" >&2; exit 1; }
field() { sed -n "s/^$1: *//p" <<<"$out"; }

last=$(find /var/backups/itoc -maxdepth 1 -type d -name '2*' | sort | tail -1)
[ -n "$last" ] || { echo "백업이 없습니다." >&2; exit 1; }
loose=$(find /var/backups/itoc /etc/itoc -type f \( -perm /077 -a ! -name '*.crt' -a ! -name '*.srl' -o ! -user root \) | wc -l)
restored=0
bash /opt/itoc/current/deploy/restore.sh "$last" itoc_restore_check || restored=$?

mkdir -p .data/security
cat >.data/security/root-checks.json <<JSON
{
  "at": "$(date -u +%FT%TZ)",
  "installed": "$(sed -n 's/^ITOC_COMMIT=//p' /opt/itoc/current/release.env)",
  "attachments": { "scanned": $(field 'Scanned files'), "infected": $(field 'Infected files') },
  "backup": { "ageHours": $((($(date +%s) - $(stat -c %Y "$last")) / 3600)), "looseFiles": $loose, "restoreExit": $restored }
}
JSON
chown -R "$SUDO_USER:" .data/security/root-checks.json
cat .data/security/root-checks.json
echo "✔ 이어서 실행하세요(sudo 없이): scripts/security/run-all.sh 05 15"
