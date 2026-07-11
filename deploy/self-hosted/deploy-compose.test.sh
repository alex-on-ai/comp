#!/usr/bin/env bash

set -euo pipefail

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
deploy_script="$script_dir/deploy-compose.sh"
temp_dir="$(mktemp -d)"
trap 'rm -rf "$temp_dir"' EXIT

cat > "$temp_dir/docker" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' "$*" >> "$DOCKER_LOG"

if [[ "${FAIL_COMPOSE_UP:-false}" == "true" && "$*" == "compose up "* ]]; then
  exit 1
fi
EOF
chmod +x "$temp_dir/docker"

export PATH="$temp_dir:$PATH"

success_log="$temp_dir/success.log"
export DOCKER_LOG="$success_log"

RUN_SEEDER=true COMPOSE_WAIT_TIMEOUT_SECONDS=42 \
  "$deploy_script" api app portal >/dev/null

cat > "$temp_dir/expected-success.log" <<'EOF'
compose build migrator seeder api app portal
compose run --rm migrator
compose run --rm seeder
compose up -d --wait --wait-timeout 42 api app portal
builder prune --all --force
image prune --all --force
EOF

diff -u "$temp_dir/expected-success.log" "$success_log"

failure_log="$temp_dir/failure.log"
export DOCKER_LOG="$failure_log"

set +e
FAIL_COMPOSE_UP=true "$deploy_script" app portal >/dev/null 2>&1
failure_status=$?
set -e

if [[ "$failure_status" -eq 0 ]]; then
  echo "Expected a failed health check to fail the deployment" >&2
  exit 1
fi

if grep -qE '^(builder|image) prune' "$failure_log"; then
  echo "Cleanup ran after a failed health check" >&2
  exit 1
fi

echo "deploy-compose tests passed"
