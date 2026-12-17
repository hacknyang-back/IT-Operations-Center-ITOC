#!/usr/bin/env bash
# 설치 묶음을 만든다: dist/itoc-<버전>.tar.gz + SHA256SUMS. sudo가 필요 없다.
# 운영 의존성과 PDF용 Chromium이 들어 있어 설치할 때 인터넷이 필요 없다.
set -Eeuo pipefail
cd "$(dirname "$0")/../.."
die() { echo "✖ $*" >&2; exit 1; }

# 점검 결과(run-all.sh가 갱신)는 코드가 아니므로 점검용 묶음에서만 허용한다. 배포용 묶음은 모두 커밋해야 한다.
allowed=(); [ -z "${ITOC_ALLOW_REPORT_CHANGES:-}" ] || allowed=(':(exclude)docs' ':(exclude)apps/web/public/security-trust.json')
[ -z "$(git status --porcelain -- . "${allowed[@]}")" ] || die "커밋하지 않은 변경이 있습니다. 묶음은 커밋과 정확히 같아야 합니다."
sha=$(git rev-parse --short=7 HEAD)
name=itoc-$(cat VERSION)
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
tree=$stage/$name

pnpm build
git archive --prefix="$name/" HEAD \
  VERSION LICENSE NOTICE package.json pnpm-lock.yaml pnpm-workspace.yaml \
  apps/api/package.json apps/api/src apps/web/package.json packages db/migrations deploy | tar -x -C "$stage"
(cd "$tree" && pnpm install --prod --frozen-lockfile --prefer-offline --filter '@itoc/api...')
cp -r apps/web/dist "$tree/apps/web/dist"

revision=$(node -p "require('./apps/api/node_modules/playwright-core/browsers.json').browsers.find((b) => b.name === 'chromium-headless-shell').revision")
browser=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}/chromium_headless_shell-$revision
[ -d "$browser" ] || die "PDF용 Chromium이 없습니다: pnpm exec playwright install chromium"
mkdir "$tree/browsers"
cp -r "$browser" "$tree/browsers/"

printf 'ITOC_COMMIT=%s\nITOC_CODE_COMMIT=%s\n' "$sha" "$(scripts/code-commit.sh)" >"$tree/release.env"
(cd "$tree" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum >SHA256SUMS)
mkdir -p dist
tar --owner=0 --group=0 --sort=name -C "$stage" -czf "dist/$name.tar.gz" "$name"
(cd dist && sha256sum "$name.tar.gz" >SHA256SUMS)
echo "✔ dist/$name.tar.gz ($sha, $(du -h "dist/$name.tar.gz" | cut -f1))"
