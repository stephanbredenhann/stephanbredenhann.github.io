#!/usr/bin/env bash
#
# Pull, back up, build and restart. Safe to run repeatedly: it does nothing when there is no new commit.
#
#   ./deploy/deploy.sh            deploy if this branch moved on origin
#   ./deploy/deploy.sh --force    rebuild and restart regardless
#
set -euo pipefail

# Braces make bash read the whole script first, so the git pull below can rewrite this file safely.
{

cd "$(dirname "$0")/.."
COMPOSE="docker compose -f deploy/compose.yaml"
BRANCH=$(git rev-parse --abbrev-ref HEAD)

log() { printf '\n\033[1m==> %s\033[0m\n' "$*"; }

log "Checking for new commits"
git fetch --quiet origin "$BRANCH"
local_sha=$(git rev-parse HEAD)
remote_sha=$(git rev-parse "origin/$BRANCH")
if [ "$local_sha" = "$remote_sha" ] && [ "${1:-}" != "--force" ]; then
  echo "Already at ${local_sha:0:8}, nothing to do."
  exit 0
fi
if [ "$local_sha" != "$remote_sha" ]; then
  git log --oneline "$local_sha..$remote_sha"
  # --ff-only on purpose: a deploy target mirrors origin and nothing else.
  git pull --ff-only --quiet origin "$BRANCH"
fi

[ -f deploy/.env ] || { echo "deploy/.env is missing. Copy deploy/.env.example and fill it in."; exit 1; }

log "Building"
# Before anything stops, so a failed build leaves the running site untouched.
$COMPOSE build

if [ "$(docker inspect -f '{{.State.Running}}' website 2>/dev/null)" = true ]; then
  log "Backing up"
  ./deploy/backup.sh
fi

log "Starting"
if ! $COMPOSE up -d --wait --wait-timeout 120; then
  echo "The site did not become healthy. Last logs:"
  $COMPOSE logs --tail 60
  exit 1
fi
$COMPOSE ps
docker image prune -f >/dev/null
log "Deployed $(git rev-parse --short HEAD)"
exit 0
}
