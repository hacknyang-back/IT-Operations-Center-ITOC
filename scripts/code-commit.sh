#!/usr/bin/env bash
# 문서와 보안 점검 결과를 뺀 나머지(코드·설정·테스트)가 마지막으로 바뀐 커밋.
# 점검 결과를 커밋해도 바뀌지 않으므로, 실행 중인 빌드가 점검한 코드와 같은지 비교할 때 쓴다.
set -euo pipefail
cd "$(dirname "$0")/.."
git log -1 --format=%H -- . ':(exclude)docs' ':(exclude,glob)**/*.md' \
  ':(exclude)apps/web/public/security-trust.json' | cut -c1-7
