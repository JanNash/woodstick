#!/bin/sh
# Checks a running site: sh deploy/smoke-test.sh http://localhost:8080
set -eu
base=$1

# path, text the content type must contain
expect() {
  type=$(curl -fsS -o /dev/null -w '%{content_type}' "$base$1") || { echo "FAIL $1"; exit 1; }
  case $type in
    *"$2"*) echo "ok   $1 ($type)" ;;
    *) echo "FAIL $1: got '$type', expected '$2'"; exit 1 ;;
  esac
}

curl -fsS --retry 10 --retry-delay 1 --retry-all-errors "$base/up" > /dev/null
expect / text/html
js=$(curl -fsS "$base/" | grep -o '/assets/[^"]*\.js' | head -1)
css=$(curl -fsS "$base/" | grep -o '/assets/[^"]*\.css' | head -1)
expect "$js" javascript
expect "$css" text/css
expect /audio-test.html text/html
expect /logo.svg image/svg+xml
expect /mods/base/mod.yaml text/yaml
expect /mods/base/dialogue/sunny.ink text/plain
expect /mods/base/audio/stage/crowd_murmur.wav audio/

# Missing files must be a real 404, not index.html (the content loader relies on it).
code=$(curl -s -o /dev/null -w '%{http_code}' "$base/mods/base/missing.yaml")
[ "$code" = 404 ] || { echo "FAIL missing file: got $code, expected 404"; exit 1; }
echo "ok   missing file (404)"
