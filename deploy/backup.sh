#!/usr/bin/env bash
#
# Copies posts, images and statistics out of the running container into ~/backups/website, keeping the last 21.
# Run it nightly with cron:   30 3 * * *  /path/to/repo/deploy/backup.sh
#
set -euo pipefail
umask 077

DIR="${BACKUP_DIR:-$HOME/backups/website}"
KEEP=21
mkdir -p "$DIR"
out="$DIR/website-$(date +%Y%m%d-%H%M%S).tar.gz"
trap 'rm -f "$out.partial"; docker exec website rm -f /data/snapshot.db' EXIT

# A plain copy of a database in use can be torn. VACUUM INTO writes a consistent one.
docker exec website node -e '
  const { DatabaseSync } = require("node:sqlite");
  require("node:fs").rmSync("/data/snapshot.db", { force: true });
  new DatabaseSync("/data/site.db").prepare("VACUUM INTO ?").run("/data/snapshot.db");'
docker exec website tar -C /data -cz snapshot.db media > "$out.partial"
mv "$out.partial" "$out"
ls -1t "$DIR"/website-*.tar.gz | tail -n +$((KEEP + 1)) | xargs -r rm --
echo "$out ($(du -h "$out" | cut -f1))"
