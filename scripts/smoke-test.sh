#!/usr/bin/env bash
# End-to-end smoke test (spec §78): serve test-site/, crawl it with the
# Website Closer API, verify rewriting, download the ZIP, and preview.
set -euo pipefail
cd "$(dirname "$0")/.."

API_PORT="${API_PORT:-18080}"
SITE_PORT="${SITE_PORT:-18081}"
export WEBSITE_CLOSER_ALLOW_PRIVATE=true   # test-site runs on localhost (admin exception, §44)
export WEBSITE_CLOSER_PORT="$API_PORT"
export WEBSITE_CLOSER_ADMIN_PASSWORD="${WEBSITE_CLOSER_ADMIN_PASSWORD:-admin123}"
export WEBSITE_CLOSER_DATA_PATH="${WEBSITE_CLOSER_DATA_PATH:-./data-smoke}"

cleanup() { kill "$SITE_PID" "$API_PID" 2>/dev/null || true; }
trap cleanup EXIT

python3 -m http.server "$SITE_PORT" --directory test-site >/dev/null 2>&1 &
SITE_PID=$!
(cd backend && node src/index.js) >/tmp/wc-api.log 2>&1 &
API_PID=$!

for i in $(seq 1 30); do curl -sf "http://127.0.0.1:$API_PORT/health" >/dev/null && break; sleep 0.5; done
echo "== API up =="

COOKIE=$(curl -s -c - -X POST "http://127.0.0.1:$API_PORT/api/v1/auth/login" \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"'"$WEBSITE_CLOSER_ADMIN_PASSWORD"'"}' >/dev/null; echo)
JAR=$(mktemp)
curl -s -c "$JAR" -X POST "http://127.0.0.1:$API_PORT/api/v1/auth/login" \
  -H 'Content-Type: application/json' -d '{"username":"admin","password":"'"$WEBSITE_CLOSER_ADMIN_PASSWORD"'"}' >/dev/null

PROJECT=$(curl -s -b "$JAR" -X POST "http://127.0.0.1:$API_PORT/api/v1/projects" \
  -H 'Content-Type: application/json' -d "{\"name\":\"test-site\",\"rootUrl\":\"http://127.0.0.1:$SITE_PORT/\"}")
PID=$(echo "$PROJECT" | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
echo "== Project $PID =="

CRAWL=$(curl -s -b "$JAR" -X POST "http://127.0.0.1:$API_PORT/api/v1/projects/$PID/crawls" \
  -H 'Content-Type: application/json' -d '{"config":{"maxDepth":3,"maxPages":50,"minDelayMs":10,"maxDelayMs":20,"allowPrivateNetworks":true}}')
SID=$(echo "$CRAWL" | python3 -c "import sys,json;print(json.load(sys.stdin)['snapshot']['id'])")
CID=$(echo "$CRAWL" | python3 -c "import sys,json;print(json.load(sys.stdin)['crawl']['id'])")
echo "== Crawl $CID snapshot $SID =="

for i in $(seq 1 60); do
  STATUS=$(curl -s -b "$JAR" "http://127.0.0.1:$API_PORT/api/v1/crawls/$CID" | python3 -c "import sys,json;print(json.load(sys.stdin)['crawl']['status'])")
  [ "$STATUS" = "COMPLETE" ] && break
  [ "$STATUS" = "FAILED" ] && { echo "Crawl failed"; cat /tmp/wc-api.log; exit 1; }
  sleep 0.5
done
echo "== Crawl status: $STATUS =="

curl -s -b "$JAR" "http://127.0.0.1:$API_PORT/api/v1/snapshots/$SID" | python3 -m json.tool | head -30

echo "== Downloading ZIP =="
curl -s -b "$JAR" "http://127.0.0.1:$API_PORT/api/v1/snapshots/$SID/download?format=zip" -o /tmp/snapshot.zip
python3 -c "import zipfile; z=zipfile.ZipFile('/tmp/snapshot.zip'); print('\n'.join(sorted(z.namelist()))); assert z.testzip() is None"
echo "== Checking rewritten HTML =="
python3 - <<PY
import zipfile
z = zipfile.ZipFile('/tmp/snapshot.zip')
html = z.read('index.html').decode()
assert 'http://127.0.0.1' not in html, "absolute URL leaked into rewritten HTML"
assert './css/main.css' in html or 'css/main.css' in html, html[:500]
assert 'sprite.svg#logo' in html
css = z.read('css/main.css').decode()
assert 'fonts/test.woff2' in css, css
print("rewrite checks passed")
PY

echo "== Preview =="
curl -s "http://127.0.0.1:$API_PORT/preview/$SID/" | head -5
echo "SMOKE TEST PASSED"
