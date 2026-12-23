#!/bin/bash
# AppyStack — Dev Server Launcher
cd "$(dirname "$0")/.."

ENV_FILE=".env"

# ── Helpers ─────────────────────────────────────────────────────────────────

env_val()        { grep "^$1=" "$ENV_FILE" 2>/dev/null | cut -d= -f2- | tr -d '"'; }
port_of_url()    { echo "$1" | grep -oE '[0-9]+$'; }
# Listeners only. A listener on [::1] alone is the hook holder (scripts/hold-hooks.ts): the server binds
# 127.0.0.1, so it is not in the way and must survive a restart.
listeners()      { lsof -nP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null | awk 'NR>1'; }
server_listeners() { listeners "$1" | grep -vF "[::1]:$1"; }
pid_on_port()    { lsof -ti ":$1" 2>/dev/null || true; }
proc_on_port()   { listeners "$1" | awk '{print $1" (pid "$2")"}' | head -1; }

# ── Validate .env ────────────────────────────────────────────────────────────

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: No .env file found."
  echo "  cp .env.example .env"
  exit 1
fi

SERVER_PORT=$(env_val PORT)
CLIENT_URL=$(env_val CLIENT_URL)
CLIENT_PORT=$(port_of_url "$CLIENT_URL")

if [[ -z "$SERVER_PORT" || -z "$CLIENT_PORT" ]]; then
  echo "ERROR: Could not read PORT or CLIENT_URL from .env"
  exit 1
fi

# ── Banner ───────────────────────────────────────────────────────────────────

echo ""
echo "══════════════════════════════════════════════"
echo "  AppyStack — Dev Server"
echo "  client: http://localhost:${CLIENT_PORT}  server: http://localhost:${SERVER_PORT}"
echo "══════════════════════════════════════════════"
echo ""

# ── Warn on shell PORT conflict ──────────────────────────────────────────────

if [[ -n "${PORT:-}" && "$PORT" != "$SERVER_PORT" ]]; then
  echo "WARNING: Shell has PORT=$PORT but .env says PORT=$SERVER_PORT"
  echo "  env.ts uses override:true so .env wins — but check your shell config."
  echo ""
fi

# ── Port conflict check: server ──────────────────────────────────────────────

SERVER_PID=$(server_listeners "$SERVER_PORT" | awk '{print $2}' | sort -u)
if [[ -n "$SERVER_PID" ]]; then
  PROC=$(server_listeners "$SERVER_PORT" | awk '{print $1" (pid "$2")"}' | head -1)
  echo "Port $SERVER_PORT is in use by: ${PROC:-pid $SERVER_PID}"
  echo ""
  echo "  [1] Kill it and start fresh"
  echo "  [2] Open browser (assume already running)"
  echo "  [3] Abort"
  echo ""
  read -rp "Choice [1/2/3]: " choice
  case "${choice:-3}" in
    1)
      echo "Killing :$SERVER_PORT ..."
      echo "$SERVER_PID" | xargs kill -9 2>/dev/null || true
      sleep 0.5
      ;;
    2)
      echo "Already running: http://localhost:${CLIENT_PORT} (start never opens a browser)"
      exit 0
      ;;
    *)
      echo "Aborted."
      exit 0
      ;;
  esac
fi

# ── Port conflict check: client ──────────────────────────────────────────────

CLIENT_PID=$(pid_on_port "$CLIENT_PORT")
if [[ -n "$CLIENT_PID" ]]; then
  PROC=$(proc_on_port "$CLIENT_PORT")
  echo "Port $CLIENT_PORT is in use by: ${PROC:-pid $CLIENT_PID}"
  echo ""
  read -rp "Kill it and continue? [y/N]: " confirm
  if [[ "${confirm:-n}" =~ ^[Yy]$ ]]; then
    echo "$CLIENT_PID" | xargs kill -9 2>/dev/null || true
    sleep 0.5
  else
    echo "Aborted."
    exit 0
  fi
fi

# ── Build shared ─────────────────────────────────────────────────────────────

echo "Building shared types..."
npm run build -w shared
echo ""

# ── Launch ───────────────────────────────────────────────────────────────────

echo "Starting via Overmind..."
echo "  overmind connect client  — attach to client logs"
echo "  overmind connect server  — attach to server logs"
echo "  overmind stop            — stop all processes"
echo ""

# ── Stop any existing Overmind session and clean stale sock ──────────────────

if [[ -S ".overmind.sock" ]]; then
  echo "Stopping existing Overmind session..."
  overmind stop 2>/dev/null || true
  sleep 1
  rm -f .overmind.sock
fi

# Starting never opens a browser tab: David opens AngelEye himself (15 Dec 2026).

overmind start
