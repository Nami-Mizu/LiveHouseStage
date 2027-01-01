#!/usr/bin/env sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$SCRIPT_DIR"

if ! command -v node >/dev/null 2>&1; then
  echo '[LiveHouseStage] Node.js 26 or newer is required. Install it from https://nodejs.org/' >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  set -- web
fi

exec node scripts/start.mjs "$@"
