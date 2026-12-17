#!/usr/bin/env bash
# 보안 점검 도구를 사용자 폴더에 설치한다. sudo가 필요 없고 시스템은 바꾸지 않는다. 다시 실행하면 빠진 것만 설치한다.
# 사용법: scripts/security/install-tools.sh   (지우기: rm -rf ~/.local/share/itoc-security)
set -Eeuo pipefail
trap 'echo "❌ 실패: 줄 $LINENO — $BASH_COMMAND" >&2' ERR
T=${ITOC_SECURITY_TOOLS:-$HOME/.local/share/itoc-security}
mkdir -p "$T"

# 주소와 공식 SHA256을 고정한다. 버전을 올릴 때 함께 바꾼다.
fetch() { # <이름> <SHA256> <주소>
  [ ! -d "$T/$1" ] || { echo "  • $1 있음"; return 0; }
  local tmp
  tmp=$(mktemp -d "$T/.new.XXXXXX")
  curl -fsSL --retry 3 -o "$tmp/archive" "$3"
  echo "$2  $tmp/archive" | sha256sum --check --quiet --strict
  mkdir "$tmp/out"
  tar -xzf "$tmp/archive" -C "$tmp/out" --strip-components=1
  mv "$tmp/out" "$T/$1"
  rm -rf "$tmp"
  echo "  • $1 설치"
}
fetch jre 18f44fab9065217f3ba61d0eef8a7b5f3c3713aa7293001b0d4ac10ede3850f0 \
  'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jre_x64_linux_hotspot_21.0.13.1_2.tar.gz'
fetch zap 422ef5424c291a6ed7154894e83df3f4e6fbad511465c0ceaf0fc47b0eb24a58 \
  https://github.com/zaproxy/zaproxy/releases/download/v2.17.1/ZAP_2.17.1_Linux.tar.gz

# Ubuntu 패키지를 설치하지 않고 풀기만 한다. 서명은 apt가 확인한다.
if [ ! -d "$T/clamav" ]; then
  tmp=$(mktemp -d "$T/.new.XXXXXX")
  packages=(clamav clamav-freshclam clamav-base)
  packages+=($(apt-cache depends clamav | sed -n 's/^ *의존: \(libclamav[0-9].*\)/\1/p;s/^ *Depends: \(libclamav[0-9].*\)/\1/p' | sort -u))
  (cd "$tmp" && apt-get download "${packages[@]}")
  for deb in "$tmp"/*.deb; do dpkg-deb -x "$deb" "$tmp/out"; done
  mv "$tmp/out" "$T/clamav"
  rm -rf "$tmp"
  echo "  • clamav 설치"
else
  echo "  • clamav 있음"
fi

for tool in semgrep gitleaks osv-scanner; do
  command -v $tool >/dev/null || echo "  ⚠️ $tool 이(가) 없습니다. 점검에서 BLOCKED로 기록됩니다."
done
echo "✔ $T ($(du -sh "$T" | cut -f1))"
