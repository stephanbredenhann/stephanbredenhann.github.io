#!/usr/bin/env bash
#
# Runs once, on the VPS, after the domain's DNS records point there: adds this site to Caddy, which then fetches the
# certificates. Not earlier, because Caddy would ask for certificates, be refused, and wait longer after every refusal.
#
#   ~/website/deploy/go-live.sh
#
set -euo pipefail
FILE="${CADDYFILE:-$HOME/stack/Caddyfile}"
SNIPPET="$(cd "$(dirname "$0")" && pwd)/Caddyfile.snippet"
NAMES=(stephanbredenhann.dev www.stephanbredenhann.dev)

here=$(curl -4fsS -m 10 https://1.1.1.1/cdn-cgi/trace | sed -n 's/^ip=//p')
for name in "${NAMES[@]}"; do
  # Asked over https, so an old answer remembered by this server does not count.
  for type in A AAAA; do
    found=$(curl -fsS -m 10 "https://dns.google/resolve?name=$name&type=$type" |
      python3 -c 'import json,sys; print(" ".join(a["data"] for a in json.load(sys.stdin).get("Answer", []) if a["type"] in (1, 28)))')
    if [ "$type" = A ] && [ "$found" != "$here" ]; then echo "$name points at '$found', not at $here. Nothing changed."; exit 1; fi
    if [ "$type" = AAAA ] && [ -n "$found" ]; then echo "$name still has an IPv6 address ($found). Remove it first. Nothing changed."; exit 1; fi
  done
done

# From outside on purpose: the container keeps the old copy of the file when an editor replaces it.
load() { docker exec -i caddy caddy reload --adapter caddyfile --config - < "$1"; }

if grep -q '^stephanbredenhann.dev {' "$FILE"; then
  echo "Already in $FILE, loading it again."
  load "$FILE"
else
  new=$(mktemp)
  trap 'rm -f "$new"' EXIT
  { cat "$FILE"; echo; cat "$SNIPPET"; } > "$new"
  # Caddy keeps the running configuration if this one is not right, and then the file stays as it was too.
  load "$new"
  cp -p "$FILE" "$FILE.bak-$(date +%Y%m%d-%H%M%S)"
  # Into the same file, not a replacement, for the reason above.
  cat "$new" > "$FILE"
fi

echo "Waiting for the certificates"
for name in "${NAMES[@]}"; do
  for _ in $(seq 30); do
    if curl -fsS -o /dev/null -m 5 --resolve "$name:443:127.0.0.1" "https://$name/" 2>/dev/null; then echo "$name works"; continue 2; fi
    sleep 3
  done
  echo "$name has no certificate yet. See: docker logs --since 5m caddy"; exit 1
done
