#!/bin/sh
# Container entrypoint: seed the prebuilt runtime and keep business data across
# image upgrades, then start the application in the foreground.
set -eu

SEED=/opt/seed
DATA="${CHATGPT2API_HOME:-/data}"
MARKER=source/.dsh-source-commit

seed_commit="$(cat "$SEED/$MARKER" 2>/dev/null || true)"
data_commit="$(cat "$DATA/$MARKER" 2>/dev/null || true)"

if [ -z "$data_commit" ]; then
  # First start (empty named volume or bind mount): copy the prebuilt runtime.
  mkdir -p "$DATA"
  cp -an "$SEED"/. "$DATA"/
elif [ "$data_commit" != "$seed_commit" ]; then
  # Image upgrade: replace the runtime tree, keep business data under
  # source/data plus root-level files (admin-key, task history, preferences...).
  old="$(mktemp -d)"
  for dir in source python runtime downloads uv-cache; do
    if [ -e "$DATA/$dir" ]; then mv "$DATA/$dir" "$old/$dir"; fi
  done
  cp -a "$SEED"/. "$DATA"/
  if [ -d "$old/source/data" ]; then
    rm -rf "$DATA/source/data"
    mv "$old/source/data" "$DATA/source/data"
  fi
  rm -rf "$old"
fi

exec node scripts/launch.mjs --no-open "$@"
