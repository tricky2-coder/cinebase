#!/usr/bin/env bash
# Starts CineBase on port 3000 with an empty database and the stand-in catalogue. Used by the app's tests.
set -e
cd "$(dirname "$0")/../../.."
export PORT="${PORT:-3000}" DATA_DIR="${DATA_DIR:-$(mktemp -d)}" TMDB_API_BASE=http://127.0.0.1:4012/3 TMDB_API_KEY=stand-in STREAM_API_URL=http://127.0.0.1:4012
export ADMIN_USERNAME="${CB_USER:-tester}" ADMIN_PASSWORD="${CB_PASSWORD:-only-for-this-build}" SESSION_SECRET="${SESSION_SECRET:-only-for-this-build}"
nohup node apps/apple/ci/catalogue.js > "$DATA_DIR/catalogue.log" 2>&1 &
nohup node server.js > "$DATA_DIR/server.log" 2>&1 &
# The pages answer a moment before the first account exists, so wait for that too
for _ in $(seq 60); do
  if curl -sf -o /dev/null "http://localhost:$PORT/login" && [ "$(grep -c "^Seeded" "$DATA_DIR/server.log")" -ge 2 ]; then echo "CineBase is up"; exit 0; fi
  sleep 0.5
done
cat "$DATA_DIR/server.log"; exit 1
