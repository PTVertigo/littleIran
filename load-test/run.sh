#!/bin/sh
# Builds a throwaway database, serves the production build against it and load tests it. From the repo root:
#   sh load-test/run.sh [scale] [users]      (defaults: 1 and 50; needs Docker, and `npm run build` in web/)
set -e
SCALE=${1:-1}
USERS=${2:-50}
URL=postgres://littleiran:littleiran@localhost:5432/littleiran_load
cd "$(dirname "$0")/../server"
q() { docker compose exec -T db psql -U littleiran -d "$1" -v ON_ERROR_STOP=1 -q "$@" >/dev/null; }
docker compose exec -T db psql -U littleiran -d littleiran -qc "DROP DATABASE IF EXISTS littleiran_load WITH (FORCE)" -c "CREATE DATABASE littleiran_load"
DATABASE_URL=$URL npx tsx scripts/migrate.ts >/dev/null
HASH=$(node -e "require('bcrypt').hash('LoadTest1!', 12).then(console.log)")
docker compose exec -T db psql -U littleiran -d littleiran_load -v ON_ERROR_STOP=1 -q -v scale="$SCALE" -v hash="$HASH" < ../load-test/seed.sql
# The host setting recommended in docs/load-testing.md: one password hash per core rather than Node's default of 4
export UV_THREADPOOL_SIZE=${UV_THREADPOOL_SIZE:-8}
NODE_ENV=production PORT=3999 DATABASE_URL=$URL npx tsx src/index.ts > ../load-test/server.log 2>&1 &
SERVER=$!
stop() {
  # on Windows the server is a grandchild of this shell, so it is found by its port
  if command -v taskkill >/dev/null 2>&1; then
    PID=$(netstat -ano | grep ':3999 .*LISTENING' | awk '{print $5}' | head -1)
    [ -n "$PID" ] && taskkill //PID "$PID" //F >/dev/null 2>&1
  else
    kill $SERVER 2>/dev/null
  fi
  echo "unhandled server errors: $(grep -c 'Unhandled error' ../load-test/server.log || true)"
  rm -f ../load-test/server.log
  docker compose exec -T db psql -U littleiran -d littleiran -qc "DROP DATABASE IF EXISTS littleiran_load WITH (FORCE)"
}
trap stop EXIT
curl -s -o /dev/null --max-time 5 --retry 30 --retry-delay 1 --retry-all-errors http://localhost:3999/api/health
MSYS_NO_PATHCONV=1 docker run --rm -i -e USERS="$USERS" grafana/k6:latest run --no-color --quiet - < ../load-test/load.js || echo "k6 exit $? (a threshold failed)"
