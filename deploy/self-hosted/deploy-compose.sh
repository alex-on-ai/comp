#!/usr/bin/env bash

set -euo pipefail

wait_timeout="${COMPOSE_WAIT_TIMEOUT_SECONDS:-300}"
run_seeder="${RUN_SEEDER:-false}"

case "$run_seeder" in
  true | false) ;;
  *)
    echo "RUN_SEEDER must be true or false" >&2
    exit 2
    ;;
esac

if (( $# > 0 )); then
  services=("$@")
else
  services=(app portal)
fi

build_services=(migrator)
if [[ "$run_seeder" == "true" ]]; then
  build_services+=(seeder)
fi
build_services+=("${services[@]}")

echo "Building self-hosted services..."
docker compose build "${build_services[@]}"

echo "Applying database migrations..."
docker compose run --rm migrator

if [[ "$run_seeder" == "true" ]]; then
  echo "Seeding reference data..."
  docker compose run --rm seeder
fi

echo "Starting services and waiting for health checks..."
docker compose up \
  -d \
  --wait \
  --wait-timeout "$wait_timeout" \
  "${services[@]}"

echo "Deployment is healthy. Removing unused build artifacts..."
docker builder prune --all --force
docker image prune --all --force

echo "Deployment and cleanup completed. Docker volumes were not modified."
