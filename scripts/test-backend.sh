#!/usr/bin/env bash
#
# Backend test suite, in Docker.
#
#   bash scripts/test-backend.sh
#
# Why this exists: `make test-backend` needs a local JDK *and* a `popelry_test`
# database, and neither is present on a fresh machine — `make up` creates only the
# `popelry` database, so the suite fails with "password authentication failed" and
# reads as a broken test rather than a missing prerequisite. This needs Docker and
# nothing else: it starts Postgres, creates the test database, and runs Maven in a
# container.
#
# The container reaches Postgres through host.docker.internal, so the test
# database does not have to be exposed to a Docker network.
set -euo pipefail

COMPOSE="docker compose -f infra/docker/docker-compose.yml"
COMPOSE_FILE="infra/docker/docker-compose.yml"
# Read from the compose file so this script and the Makefile cannot drift apart.
TEST_DB_USER="$(sed -n 's/^ *POSTGRES_USER: *//p' "$COMPOSE_FILE" | head -1)"
TEST_DB_PASSWORD="$(sed -n 's/^ *POSTGRES_PASSWORD: *//p' "$COMPOSE_FILE" | head -1)"
TEST_DB_NAME="popelry_test"
MAVEN_IMAGE="maven:3.9-eclipse-temurin-21"

echo "==> Starting Postgres"
$COMPOSE up -d postgres
until $COMPOSE exec -T postgres pg_isready -U "$TEST_DB_USER" >/dev/null 2>&1; do
  sleep 1
done

echo "==> Ensuring $TEST_DB_NAME exists"
$COMPOSE exec -T postgres psql -U "$TEST_DB_USER" -d postgres -tAc \
  "SELECT 1 FROM pg_database WHERE datname='$TEST_DB_NAME'" | grep -q 1 \
  || $COMPOSE exec -T postgres createdb -U "$TEST_DB_USER" "$TEST_DB_NAME"

# Git Bash rewrites anything that looks like a path, which turns `-w /app` into
# `C:/Program Files/Git/app` and fails with "the working directory is invalid".
# Disable the rewriting and hand Docker a host path it understands.
if command -v cygpath >/dev/null 2>&1; then
  HOST_DIR="$(cygpath -m "$PWD/services/backend")"
else
  HOST_DIR="$PWD/services/backend"
fi

echo "==> Running backend tests"
MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*' docker run --rm \
  --add-host=host.docker.internal:host-gateway \
  -v "$HOST_DIR:/app" \
  -w /app \
  -e SPRING_DATASOURCE_URL="jdbc:postgresql://host.docker.internal:5432/$TEST_DB_NAME" \
  -e SPRING_DATASOURCE_USERNAME="$TEST_DB_USER" \
  -e SPRING_DATASOURCE_PASSWORD="$TEST_DB_PASSWORD" \
  "$MAVEN_IMAGE" mvn -B test "$@"
