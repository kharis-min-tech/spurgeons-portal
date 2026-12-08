#!/bin/zsh
# Spurgeons Portal — local server. Double-click this file, or run ./start.command
cd "$(dirname "$0")"

if command -v node >/dev/null 2>&1; then
  echo "Checking the portal..."
  if ! node test.js; then
    echo "The checks failed, so the portal has not been started."
    echo "Press return to close."; read
    exit 1
  fi
else
  echo "node is not installed, so the checks were skipped."
fi

PORT=8777
while lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; do PORT=$((PORT+1)); done
echo ""
echo "Spurgeons Portal running at http://localhost:$PORT"
echo "Served to this computer only. A phone on the wi-fi cannot reach it, so a"
echo "phone camera cannot open a door code - use the camera on the Check in page."
echo ""
echo "Press Control-C to stop."
( sleep 1; open "http://localhost:$PORT" ) &
exec python3 -m http.server $PORT --bind 127.0.0.1
