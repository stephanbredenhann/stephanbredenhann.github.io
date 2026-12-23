#!/usr/bin/env bash
#
# Puts a backup back, replacing the posts, statistics and images that are there now. The site must be running.
#
#   ~/website/deploy/restore.sh ~/backups/website/website-20270101-033000.tar.gz
#
set -euo pipefail
DOCKER="${DOCKER:-docker}"
file="${1:?which backup?}"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
tar -C "$work" -xzf "$file"

if [ "${2:-}" != "--yes" ]; then
  read -rp "Replace everything on the site with $(basename "$file")? Type yes: " answer
  [ "$answer" = yes ] || exit 1
fi
# All or nothing: if anything goes wrong the database stays as it was.
$DOCKER exec -i website-db pg_restore -U site -d site --clean --if-exists --single-transaction --no-owner < "$work/site.dump"
$DOCKER exec -i website tar -C /app/uploads -xf - < "$work/uploads.tar"
# Restarting applies any newer migrations.
$DOCKER restart website > /dev/null
echo "Restored."
