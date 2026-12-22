#!/usr/bin/env bash
# Выложить сайт игры: web/ и картинки → ветка gh-pages (GitHub Pages). Запуск из корня репозитория после коммита.
set -euo pipefail
root=$(git rev-parse --show-toplevel); sha=$(git -C "$root" rev-parse --short HEAD)
[ -z "$(git -C "$root" status --porcelain web assets/media)" ] || { echo "Сначала закоммитьте web/ и assets/media"; exit 1; }
tmp=$(mktemp -d); trap 'git -C "$root" worktree remove --force "$tmp/p" 2>/dev/null || true; rm -rf "$tmp"' EXIT
git -C "$root" fetch -q origin gh-pages
git -C "$root" worktree add -q --detach "$tmp/p" origin/gh-pages
cd "$tmp/p"; git rm -rqf . ; cp -r "$root/web/." .; rm -f art.html; mkdir -p img; cp "$root"/assets/media/*.jpg img/; touch .nojekyll
git add -A; git diff --cached --quiet && { echo "Сайт уже свежий"; exit 0; }
git commit -qm "Сайт игры из $sha"; git push -q origin HEAD:gh-pages; echo "Сайт выложен из $sha"
