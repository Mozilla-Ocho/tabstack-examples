#!/usr/bin/env bash
# npm run bench: latency of the Tabstack calls next to a local SearXNG.
# Needs TABSTACK_API_KEY in the environment and Docker (SearXNG runs in a container).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${TABSTACK_API_KEY:?Set TABSTACK_API_KEY in the environment}"

if ! curl -s -m 2 "http://localhost:18080/search?q=ping&format=json" >/dev/null; then
  echo "Starting local SearXNG (latency comparison only)..."
  docker rm -f tabstack-example-searxng >/dev/null 2>&1 || true
  docker run -d --name tabstack-example-searxng -p 127.0.0.1:18080:8080 -v "$PWD/searxng:/etc/searxng" searxng/searxng:latest >/dev/null
  for _ in $(seq 1 40); do curl -s -m 2 "http://localhost:18080/search?q=ping&format=json" >/dev/null && break; sleep 1; done
fi

npx tsx scripts/bench.ts
