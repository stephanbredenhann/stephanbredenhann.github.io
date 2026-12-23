#!/usr/bin/env bash
#
# Saves posts, statistics and images into ~/backups/website, keeping the last 21.
# Runs on the VPS, nightly from cron:   30 3 * * *  $HOME/website/deploy/backup.sh
# Put one back with:                    ./restore.sh <file>
#
set -euo pipefail
umask 077

DIR="${BACKUP_DIR:-$HOME/backups/website}"
DOCKER="${DOCKER:-docker}"
KEEP=21
mkdir -p "$DIR"
work=$(mktemp -d "$DIR/.partial-XXXXXX")
trap 'rm -rf "$work"' EXIT

$DOCKER exec website-db pg_dump -U site -Fc site > "$work/site.dump"
$DOCKER exec website tar -C /app/uploads -cf - . > "$work/uploads.tar"
# A dump that cannot be read back is not a backup.
$DOCKER exec -i website-db pg_restore --list < "$work/site.dump" > /dev/null

out="$DIR/website-$(date +%Y%m%d-%H%M%S).tar.gz"
tar -C "$work" -czf "$work/all.tar.gz" site.dump uploads.tar
mv "$work/all.tar.gz" "$out"
ls -1t "$DIR"/website-*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm --
echo "$out ($(du -h "$out" | cut -f1))"
