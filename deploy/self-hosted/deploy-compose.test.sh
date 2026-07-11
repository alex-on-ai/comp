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

cat > "$temp_dir/curl" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail

printf '%s\n' "${*: -1}" >> "$CURL_LOG"

if [[ "${FAIL_CURL:-false}" == "true" ]]; then
  exit 1
fi
EOF
chmod +x "$temp_dir/curl"

export PATH="$temp_dir:$PATH"

success_log="$temp_dir/success.log"
export DOCKER_LOG="$success_log"
export CURL_LOG="$temp_dir/curl-success.log"

RUN_SEEDER=true \
  COMPOSE_WAIT_TIMEOUT_SECONDS=42 \
  POST_DEPLOY_HEALTHCHECK_URLS="https://api.example/health https://app.example/" \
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

cat > "$temp_dir/expected-curl-success.log" <<'EOF'
https://api.example/health
https://app.example/
EOF

diff -u "$temp_dir/expected-curl-success.log" "$CURL_LOG"

sequential_log="$temp_dir/sequential.log"
export DOCKER_LOG="$sequential_log"

COMPOSE_BUILD_SEQUENTIAL=true "$deploy_script" app portal >/dev/null

cat > "$temp_dir/expected-sequential.log" <<'EOF'
compose build migrator
compose build app
compose build portal
compose run --rm migrator
compose up -d --wait --wait-timeout 300 app portal
builder prune --all --force
image prune --all --force
EOF

diff -u "$temp_dir/expected-sequential.log" "$sequential_log"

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

health_failure_log="$temp_dir/health-failure.log"
export DOCKER_LOG="$health_failure_log"

set +e
FAIL_CURL=true \
  POST_DEPLOY_HEALTHCHECK_URLS="https://api.example/health" \
  "$deploy_script" app portal >/dev/null 2>&1
health_failure_status=$?
set -e

if [[ "$health_failure_status" -eq 0 ]]; then
  echo "Expected a failed URL health check to fail the deployment" >&2
  exit 1
fi

if grep -qE '^(builder|image) prune' "$health_failure_log"; then
  echo "Cleanup ran after a failed URL health check" >&2
  exit 1
fi

echo "deploy-compose tests passed"
