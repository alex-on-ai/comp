#!/bin/sh
set -eu

export COMP_MCP_ENV_FILE="${COMP_MCP_WRITE_ENV_FILE:-$HOME/.config/comp-ai/icaredx-comp-mcp-write.env}"
exec "$(dirname -- "$0")/comp-mcp-self-hosted.sh" "$@"
