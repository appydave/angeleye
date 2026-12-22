#!/bin/bash
# Run the BUILT AngelEye server in the foreground, for a supervisor such as launchd (the dev server is scripts/app.sh).
# home: angeleye owner: appy-developer@exec
# Needs: npm ci && npm run build, and a .env with NODE_ENV=production. The page and the API share one port.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export NVM_DIR="${NVM_DIR:-$HOME/.nvm}"
# nvm's default is looked up at each start, so a Node update does not break the service.
[ -s "$NVM_DIR/nvm.sh" ] && . "$NVM_DIR/nvm.sh" --no-use && nvm use --silent default >/dev/null
export PATH="$PATH:/opt/homebrew/bin:/usr/local/bin:/usr/sbin"
cd "$ROOT/server"
exec node dist/index.js
