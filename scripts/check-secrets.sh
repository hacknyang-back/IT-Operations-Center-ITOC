#!/usr/bin/env bash
# 커밋하려는 내용에 .env 파일이나 .env의 실제 비밀 값이 들어 있으면 막는다. 값은 출력하지 않는다.
# 저장소를 새로 받으면 한 번 실행: git config core.hooksPath .githooks
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

if git diff --cached --name-only --diff-filter=d | grep -E '(^|/)\.env(\..+)?$' | grep -vE '(^|/)\.env\.example$'; then
  echo '✖ .env 파일은 커밋할 수 없습니다.' >&2
  exit 1
fi
[ -f .env ] || exit 0

values=$(
  {
    grep -E '^[A-Z_]*(PASSWORD|SECRET|TOKEN|KEY)=' .env | cut -d= -f2- || true
    grep -oE '://[^:/@]+:[^@]+@' .env | sed -E 's#^://[^:]+:(.*)@$#\1#' || true
  } | sed -E "s/^[\"']|[\"']\$//g" | awk 'length($0) >= 8' | sort -u
)
[ -n "$values" ] || exit 0

# 파일 이름만 알려 준다.
found=$(git diff --cached --name-only --diff-filter=d -z |
  while IFS= read -r -d '' file; do
    # grep -q는 찾자마자 끝나 git show가 신호로 죽고, pipefail 때문에 '없음'이 된다. 끝까지 읽게 한다.
    if git show ":$file" | grep -aF -f <(printf '%s\n' "$values") >/dev/null; then printf '%s\n' "$file"; fi
  done)
if [ -n "$found" ]; then
  echo '✖ .env의 비밀 값이 들어 있는 파일:' >&2
  echo "$found" >&2
  exit 1
fi
