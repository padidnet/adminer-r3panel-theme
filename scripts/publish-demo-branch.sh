#!/usr/bin/env bash
set -euo pipefail

OUT_DIR=${1:-dist-static-demo}
BRANCH=${2:-gh-pages}
MESSAGE=${3:-Update static Adminer demo}
ROOT=$(git rev-parse --show-toplevel)
TMP=$(mktemp -d "${TMPDIR:-/tmp}/adminer-demo-worktree.XXXXXX")
AUTHOR_NAME=padidadmin
AUTHOR_EMAIL=362358943+padidadmin@users.noreply.github.com

cleanup() {
  git -C "$ROOT" worktree remove --force "$TMP" >/dev/null 2>&1 || true
  rm -rf "$TMP"
  git -C "$ROOT" worktree prune >/dev/null 2>&1 || true
}
trap cleanup EXIT

OUT_DIR=$(cd "$OUT_DIR" && pwd)
if [ ! -f "$OUT_DIR/index.html" ]; then
  echo "publish-demo-branch: $OUT_DIR does not look like a built demo" >&2
  exit 1
fi

if git -C "$ROOT" fetch origin "$BRANCH" >/dev/null 2>&1; then
  BASE=$(git -C "$ROOT" rev-parse FETCH_HEAD)
else
  EMPTY_TREE=$(git -C "$ROOT" hash-object -t tree /dev/null)
  BASE=$(GIT_AUTHOR_NAME="$AUTHOR_NAME" GIT_AUTHOR_EMAIL="$AUTHOR_EMAIL" \
    GIT_COMMITTER_NAME="$AUTHOR_NAME" GIT_COMMITTER_EMAIL="$AUTHOR_EMAIL" \
    git -C "$ROOT" commit-tree "$EMPTY_TREE" -m "Initialize static demo branch")
fi

rm -rf "$TMP"
git -C "$ROOT" worktree add --detach "$TMP" "$BASE" >/dev/null

for attempt in 1 2 3 4 5; do
  if [ "$attempt" -gt 1 ]; then
    git -C "$ROOT" fetch origin "$BRANCH" >/dev/null 2>&1 || true
    git -C "$TMP" reset --hard "$(git -C "$ROOT" rev-parse FETCH_HEAD)" >/dev/null
    git -C "$TMP" clean -fdx >/dev/null
  fi
  find "$TMP" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf -- {} +
  cp -a "$OUT_DIR"/. "$TMP"/
  git -C "$TMP" add -A
  if git -C "$TMP" diff --cached --quiet; then
    echo "Static demo branch $BRANCH is already up to date"
    exit 0
  fi
  GIT_AUTHOR_NAME="$AUTHOR_NAME" GIT_AUTHOR_EMAIL="$AUTHOR_EMAIL" \
    GIT_COMMITTER_NAME="$AUTHOR_NAME" GIT_COMMITTER_EMAIL="$AUTHOR_EMAIL" \
    git -C "$TMP" commit -m "$MESSAGE" >/dev/null
  if git -C "$TMP" push origin "HEAD:refs/heads/$BRANCH"; then
    echo "Published static demo to $BRANCH ($(git -C "$TMP" rev-parse --short HEAD))"
    exit 0
  fi
  sleep $((attempt * 2))
done

echo "publish-demo-branch: failed to push $BRANCH after retries" >&2
exit 1
