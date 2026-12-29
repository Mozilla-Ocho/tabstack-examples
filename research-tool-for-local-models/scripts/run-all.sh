#!/usr/bin/env bash
# npm start: the local model with both web tools, then the Open WebUI adapter check.
# Needs TABSTACK_API_KEY in the environment and Ollama installed.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${TABSTACK_API_KEY:?Set TABSTACK_API_KEY in the environment}"
MODEL="${OLLAMA_MODEL:-qwen3:8b}"

if ! curl -s -m 2 http://localhost:11434/api/tags >/dev/null; then
  echo "Starting Ollama..."
  (ollama serve >/dev/null 2>&1 &)
  for _ in $(seq 1 20); do curl -s -m 2 http://localhost:11434/api/tags >/dev/null && break; sleep 1; done
fi
ollama list | grep -q "^${MODEL}" || ollama pull "$MODEL"

npx tsc -p .
echo "== 1/2 local model with web tools =="
npx tsx scripts/demo.ts
echo "== 2/2 Open WebUI adapter =="
npx tsx scripts/check-adapter.ts
