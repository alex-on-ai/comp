#!/usr/bin/env sh
set -eu

ROOT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
ENV_FILE=${COMP_MCP_ENV_FILE:-"$HOME/.config/comp-ai/icaredx-comp-mcp.env"}

if [ -f "$ENV_FILE" ]; then
  set -a
  # shellcheck disable=SC1090
  . "$ENV_FILE"
  set +a
fi

COMP_MCP_SERVER_URL=${COMP_MCP_SERVER_URL:-"https://api.20.83.108.30.sslip.io"}
COMP_MCP_MODE=${COMP_MCP_MODE:-"dynamic"}

if [ -z "${COMP_MCP_API_KEY:-}" ]; then
  cat >&2 <<EOF
Missing COMP_MCP_API_KEY.

Set it in the environment or create:
  $ENV_FILE

Expected format:
  COMP_MCP_SERVER_URL='$COMP_MCP_SERVER_URL'
  COMP_MCP_API_KEY='comp_...'
EOF
  exit 2
fi

LOCAL_BIN="$ROOT_DIR/apps/mcp-server/bin/mcp-server.js"

if [ -f "$LOCAL_BIN" ]; then
  MCP_COMMAND="node"
  MCP_ARGS="$LOCAL_BIN"
else
  MCP_COMMAND="npx"
  MCP_ARGS="-y @trycompai/mcp-server"
fi

if [ -n "$COMP_MCP_MODE" ]; then
  # Word splitting is intentional for MCP_ARGS, which is controlled above.
  # shellcheck disable=SC2086
  exec "$MCP_COMMAND" $MCP_ARGS start \
    --mode "$COMP_MCP_MODE" \
    --apikey "$COMP_MCP_API_KEY" \
    --server-url "$COMP_MCP_SERVER_URL" \
    "$@"
fi

# Word splitting is intentional for MCP_ARGS, which is controlled above.
# shellcheck disable=SC2086
exec "$MCP_COMMAND" $MCP_ARGS start \
  --apikey "$COMP_MCP_API_KEY" \
  --server-url "$COMP_MCP_SERVER_URL" \
  "$@"
