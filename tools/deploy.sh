#!/bin/sh
# ビルド結果を gh-pages ブランチへ公開する
set -eu
cd "$(dirname "$0")/.."
npm test
npm run build
name=$(git config user.name); mail=$(git config user.email); url=$(git remote get-url origin); rev=$(git rev-parse --short HEAD)
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
cp -r dist/. "$tmp"; touch "$tmp/.nojekyll"
git -C "$tmp" init -q -b gh-pages
git -C "$tmp" add -A
git -C "$tmp" -c user.name="$name" -c user.email="$mail" commit -q -m "Deploy $rev"
git -C "$tmp" push -q --force "$url" gh-pages
