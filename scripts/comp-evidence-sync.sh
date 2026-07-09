#!/bin/sh
set -eu

ENV_FILE="${COMP_SYNC_ENV_FILE:-$HOME/.config/comp-ai/icaredx-comp-sync.env}"
if [ ! -f "$ENV_FILE" ]; then
  echo "Missing Comp sync environment file: $ENV_FILE" >&2
  exit 1
fi

set -a
. "$ENV_FILE"
set +a

REPO_ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
exec bun "$REPO_ROOT/tools/comp-evidence-sync/cli.ts" "$@"
