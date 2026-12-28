#!/usr/bin/env bash
# 처음 보는 스킬을 닫힌 작업방에서 돌려 본다. 담당자가 개발자 PC(리눅스 VM)에서 실행한다. ITOC 서버에서는 쓰지 않는다.
# 사용법: sudo bash deploy/ai-room/room.sh <스킬 폴더>
#
# 컨테이너에는 스킬 폴더 하나만 읽기 전용으로 들어간다. 네트워크가 없고, 홈 폴더와 Docker 소켓을 넣지 않는다.
set -euo pipefail
die() { printf '✖ %s\n' "$*" >&2; exit 1; }

[ $# -eq 1 ] || die "사용법: sudo bash $0 <스킬 폴더>"
skill=$(readlink -f -- "$1") || die "폴더를 찾을 수 없습니다: $1"
[ -f "$skill/SKILL.md" ] || die "SKILL.md가 있는 폴더만 돌립니다: $skill"
case $skill in *[:,]*) die "경로에 : 이나 , 가 있으면 돌릴 수 없습니다." ;; esac
[ "${SUDO_USER:-$(id -un)}" != ai-agent ] || die "AI 전용 계정으로는 돌리지 않습니다. 담당자 계정으로 실행하세요."
docker image inspect itoc-ai-room >/dev/null 2>&1 || die "작업방이 없습니다. 먼저: sudo bash deploy/ai-room/setup.sh"

exec timeout --kill-after=10 600 docker run --rm \
  --network none \
  --read-only \
  --tmpfs /work:rw,exec,nosuid,nodev,size=128m,mode=1777 \
  --mount "type=bind,source=$skill,target=/skill,readonly" \
  --user 65534:65534 \
  --cap-drop ALL \
  --security-opt no-new-privileges \
  --pids-limit 128 --memory 512m --memory-swap 512m --cpus 1 \
  itoc-ai-room
