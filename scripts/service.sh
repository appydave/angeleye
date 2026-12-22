#!/bin/bash
# AngelEye as a login service on a teammate's Mac: install | off | on | status
# home: angeleye owner: appy-developer@exec
# launchd starts it at login and again if it stops. Loopback only (HOST=127.0.0.1 in .env).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LABEL=com.appydave.angeleye
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
LOG="$HOME/Library/Logs/angeleye-server.log"
GUI="gui/$(id -u)"
case "${1:-status}" in
  install)
    [ -f "$ROOT/server/dist/index.js" ] || { echo "build first: npm ci && npm run build"; exit 1; }
    grep -q '^HOST=127.0.0.1$' "$ROOT/.env" || { echo ".env must say HOST=127.0.0.1"; exit 1; }
    cat > "$PLIST" <<P
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<!-- home: angeleye owner: appy-developer@exec. Turn off: $ROOT/scripts/service.sh off -->
	<key>Label</key><string>$LABEL</string>
	<key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/scripts/serve.sh</string></array>
	<key>RunAtLoad</key><true/>
	<key>KeepAlive</key><true/>
	<key>ThrottleInterval</key><integer>30</integer>
	<key>ProcessType</key><string>Background</string>
	<key>StandardOutPath</key><string>$LOG</string>
	<key>StandardErrorPath</key><string>$LOG</string>
</dict>
</plist>
P
    plutil -lint "$PLIST" && launchctl bootstrap "$GUI" "$PLIST" ;;
  off) launchctl disable "$GUI/$LABEL"; launchctl bootout "$GUI/$LABEL"; echo "off, and stays off after a restart" ;;
  on) launchctl enable "$GUI/$LABEL"; launchctl bootstrap "$GUI" "$PLIST"; echo on ;;
  status) launchctl print "$GUI/$LABEL" 2>/dev/null | grep -E '^\s(state|pid|runs|last exit code)' || echo "not loaded" ;;
  *) echo "usage: service.sh install|off|on|status"; exit 2 ;;
esac
