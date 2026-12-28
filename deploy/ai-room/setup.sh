#!/usr/bin/env bash
# 개발자 PC(리눅스 VM)에 AI 전용 계정과 작업방을 만든다. 두 번 돌려도 된다. ITOC 서버에서는 돌리지 않는다.
# 사용법: sudo bash deploy/ai-room/setup.sh
#
# 하는 일
#  1. ai-agent 계정: 비밀번호 로그인 없음, sudo 없음, docker 그룹 아님(docker 그룹은 root와 같다)
#  2. 작업방 이미지 itoc-ai-room (Docker가 있을 때만. Docker는 설치하지 않는다)
# 되돌리기: sudo userdel ai-agent  (홈 폴더는 남는다. 안을 보고 직접 지운다)
#           sudo docker image rm itoc-ai-room
set -euo pipefail
die() { printf '✖ %s\n' "$*" >&2; exit 1; }
info() { printf '  • %s\n' "$*"; }
here=$(cd "$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")" && pwd)

[ "$(id -u)" -eq 0 ] || die "sudo로 실행하세요: sudo bash $0"
[ ! -e /opt/itoc ] || die "여기는 ITOC 서버입니다. 작업방은 개발자 PC에만 둡니다."

if ! id ai-agent >/dev/null 2>&1; then
  useradd --create-home --shell /bin/bash --comment 'AI 전용 계정' ai-agent
  passwd --lock ai-agent >/dev/null
  info "ai-agent 계정을 만들었습니다."
fi
chmod 700 "$(getent passwd ai-agent | cut -d: -f6)"
# 이 그룹들은 모두 root가 되는 길이 있다.
for group in sudo wheel adm docker lxd libvirt disk; do
  if id -nG ai-agent | tr ' ' '\n' | grep -qx "$group"; then
    die "ai-agent가 $group 그룹에 있습니다. 빼고 다시 실행하세요: sudo gpasswd -d ai-agent $group"
  fi
done
info "ai-agent의 그룹: $(id -nG ai-agent)"

# AI 전용 계정이 사람의 폴더를 읽을 수 있으면 계정을 나눈 뜻이 없다. 남의 권한은 바꾸지 않고 알리기만 한다.
if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
  home=$(getent passwd "$SUDO_USER" | cut -d: -f6)
  if runuser -u ai-agent -- test -r "$home"; then
    info "주의: ai-agent가 $SUDO_USER 의 홈 폴더를 볼 수 있습니다. 막으려면: chmod o-rx $home"
  else
    info "ai-agent는 $SUDO_USER 의 홈 폴더를 볼 수 없습니다."
  fi
fi

if command -v docker >/dev/null; then
  docker build --tag itoc-ai-room "$here"
  info "작업방을 만들었습니다. 쓰는 법: sudo bash deploy/ai-room/room.sh <스킬 폴더>"
else
  info "Docker가 없어 작업방은 만들지 않았습니다. 설치한 뒤 다시 실행하세요: sudo apt-get install docker.io"
fi
