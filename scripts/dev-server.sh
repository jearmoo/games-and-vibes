#!/usr/bin/env bash
set -euo pipefail

# Start a game's dev server + client on custom ports.
# Usage: ./scripts/dev-server.sh <game> [client-port]
#
# Examples:
#   ./scripts/dev-server.sh adtaboo 5180
#   ./scripts/dev-server.sh cave
#   ./scripts/dev-server.sh landing
#
# The server gets a free port automatically. The client proxies to it.
# Without a client port, the game's own default dev port is used.
# Room/metrics data is stored in /tmp to avoid conflicts with Docker.

# One line per app: names (comma separated) | directory | proxy env var | default client port
# An app with no proxy env var has no server (client only).
APPS=(
  "adtaboo|games/adtaboo|ADTABOO_SERVER_PORT|5173"
  "charades|games/charades|CHARADES_SERVER_PORT|5174"
  "tworooms|games/two-rooms-and-a-boom|TWOROOMS_SERVER_PORT|5175"
  "interference|games/interference|INTERFERENCE_SERVER_PORT|5179"
  "cave,odes|games/odes-for-cave-men|CAVE_SERVER_PORT|5177"
  "yip-yap,yipyap|games/yip-yap|YIPYAP_SERVER_PORT|5178"
  "decrypto|games/decrypto|DECRYPTO_SERVER_PORT|5176"
  "landing|apps/landing||3000"
)

GAME="${1:?Usage: $0 <game> [client-port]}"

APP_DIR=""
for entry in "${APPS[@]}"; do
  IFS='|' read -r names dir env_var default_port <<< "$entry"
  if [[ ",$names," == *",$GAME,"* ]]; then
    APP_DIR="$dir"
    PORT_ENV_VAR="$env_var"
    CLIENT_PORT="${2:-$default_port}"
  fi
done

if [[ -z "$APP_DIR" ]]; then
  echo "Unknown game: $GAME"
  echo "Available: $(printf '%s\n' "${APPS[@]}" | cut -d'|' -f1 | paste -sd' ' -)"
  exit 1
fi

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLIENT_DIR="$APP_DIR"
[[ -d "$ROOT/$APP_DIR/client" ]] && CLIENT_DIR="$APP_DIR/client"
SERVER_PID=""

cleanup() {
  echo ""
  echo "Shutting down..."
  kill $SERVER_PID $CLIENT_PID 2>/dev/null || true
  wait $SERVER_PID $CLIENT_PID 2>/dev/null || true
}
trap cleanup EXIT

if [[ -n "$PORT_ENV_VAR" ]]; then
  SERVER_PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("",0)); print(s.getsockname()[1]); s.close()')

  echo "Starting $GAME dev server..."
  echo "  Server: port $SERVER_PORT"
  echo "  Client: port $CLIENT_PORT (proxying to $SERVER_PORT)"
  echo "  Data:   /tmp/${GAME}-rooms.json, /tmp/${GAME}-metrics.json"
  echo ""

  cd "$ROOT/$APP_DIR/server"
  PORT=$SERVER_PORT \
  ROOMS_PATH="/tmp/${GAME}-rooms.json" \
  METRICS_PATH="/tmp/${GAME}-metrics.json" \
    npx tsx src/index.ts &
  SERVER_PID=$!

  # Wait for server to be ready
  for i in $(seq 1 30); do
    if nc -z localhost "$SERVER_PORT" 2>/dev/null; then
      break
    fi
    sleep 0.5
  done

  export "$PORT_ENV_VAR=$SERVER_PORT"
else
  echo "Starting $GAME client on port $CLIENT_PORT (no server)..."
fi

cd "$ROOT/$CLIENT_DIR"
export VITE_PORT=$CLIENT_PORT
npx vite --port "$CLIENT_PORT" --strictPort &
CLIENT_PID=$!

echo ""
echo "Ready! Open http://localhost:$CLIENT_PORT"
echo "Press Ctrl+C to stop."

wait
