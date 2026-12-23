#!/usr/bin/env bash
#
# Builds the site here and starts it on the VPS. Run it on your own computer, from any commit:
#
#   ./deploy/deploy.sh <ssh host>
#
# Nothing is built on the VPS: it has no swap, and a build there could push the other sites out of memory.
# The settings stay on the VPS, in ~/website/deploy/.env (see .env.example).
#
set -euo pipefail

HOST="${1:?which ssh host?}"
DIR=website/deploy
cd "$(dirname "$0")/.."

ENGINE="${ENGINE:-$(docker info >/dev/null 2>&1 && echo docker || echo podman)}"
# The full name, because Podman would otherwise call it localhost/website.
IMAGE=docker.io/library/website:latest

log() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

[ -z "$(git status --porcelain)" ] || echo "Note: this includes changes that are not committed."
ssh "$HOST" "test -f $DIR/.env" || { echo "~/$DIR/.env is missing on $HOST. Copy deploy/.env.example there and fill it in."; exit 1; }

log "Building"
"$ENGINE" build -t "$IMAGE" .

log "Sending"
# One stream over one connection. What runs now stays available as website:previous.
"$ENGINE" save "$IMAGE" | gzip -1 | ssh "$HOST" '
  set -e
  old=$(docker image inspect -f "{{.Id}}" website:previous 2>/dev/null || true)
  if docker image inspect website:latest >/dev/null 2>&1; then docker tag website:latest website:previous; fi
  docker load
  # Only our own leftover. Refused, and harmless, if the image is still in use.
  if [ -n "$old" ]; then docker image rm "$old" >/dev/null 2>&1 || true; fi'
tar -cf - -C deploy compose.yaml backup.sh restore.sh go-live.sh Caddyfile.snippet .env.example | ssh "$HOST" "tar -xf - -C $DIR"

log "Starting"
ssh "$HOST" bash -s <<REMOTE
set -euo pipefail
cd $DIR
if [ "\$(docker inspect -f '{{.State.Running}}' website 2>/dev/null)" = true ]; then ./backup.sh; fi
if ! docker compose up -d --wait --wait-timeout 120; then
  echo "The site did not become healthy. Last logs:"
  docker compose logs --tail 60
  echo "To go back:  docker tag website:previous website:latest && docker compose up -d --wait   (in ~/$DIR)"
  exit 1
fi
docker compose ps
REMOTE
log "Deployed $(git rev-parse --short HEAD)"
