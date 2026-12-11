

cd "$(dirname "$0")"

echo "Checking the portal..."
if ! node test.js; then
  echo ""
  echo "The checks failed, so nothing has been started."
  echo "Press return to close."; read
  exit 1
fi

PORT=8777
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo ""
  echo "Something is already using port $PORT, and the portal has to be on that"
  echo "one — the API refuses pages served from anywhere else."
  echo ""
  echo "Find it with:  lsof -nP -iTCP:$PORT -sTCP:LISTEN"
  echo "Press return to close."; read
  exit 1
fi

if lsof -nP -iTCP:8787 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "The API is already running on 8787. Leaving it alone."
else
  echo "Starting the Hub API..."
  ( cd api && npx wrangler dev --port 8787 ) &
  API=$!
  # Wait for it to answer rather than guessing at a number of seconds.
  for i in $(seq 1 40); do
    if curl -s -o /dev/null http://localhost:8787/health; then break; fi
    sleep 0.5
  done
fi

echo ""
curl -s http://localhost:8787/health || echo "The API is not answering yet."
echo ""
echo "Spurgeons Hub at http://localhost:$PORT"
echo "Served to this computer only."
echo ""
echo "Press Control-C to stop both."

cleanup() { [ -n "$API" ] && kill $API 2>/dev/null; exit 0; }
trap cleanup INT TERM

( sleep 1; open "http://localhost:$PORT" ) &
python3 -m http.server $PORT --bind 127.0.0.1
cleanup
