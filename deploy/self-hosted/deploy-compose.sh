#!/usr/bin/env bash

set -euo pipefail

wait_timeout="${COMPOSE_WAIT_TIMEOUT_SECONDS:-300}"
run_seeder="${RUN_SEEDER:-false}"
healthcheck_urls="${POST_DEPLOY_HEALTHCHECK_URLS:-}"
sequential_builds="${COMPOSE_BUILD_SEQUENTIAL:-false}"

case "$run_seeder:$sequential_builds" in
  true:true | true:false | false:true | false:false) ;;
  *)
    echo "RUN_SEEDER and COMPOSE_BUILD_SEQUENTIAL must be true or false" >&2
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
if [[ "$sequential_builds" == "true" ]]; then
  for service in "${build_services[@]}"; do
    docker compose build "$service"
  done
else
  docker compose build "${build_services[@]}"
fi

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

if [[ -n "$healthcheck_urls" ]]; then
  read -r -a urls <<< "$healthcheck_urls"
  for url in "${urls[@]}"; do
    echo "Verifying $url..."
    curl \
      --fail \
      --silent \
      --show-error \
      --retry 12 \
      --retry-delay 5 \
      --retry-all-errors \
      --max-time 15 \
      "$url" >/dev/null
  done
fi

echo "Deployment is healthy. Removing unused build artifacts..."
docker builder prune --all --force
docker image prune --all --force

echo "Deployment and cleanup completed. Docker volumes were not modified."
