#!/usr/bin/env bash
set -euo pipefail
umask 077

usage() {
  echo 'Usage: scripts/export-d1-backup.sh --database <exact-wrangler-db-name> --output <absolute-path-outside-repo>' >&2
  exit 2
}

DB_NAME=''
OUTPUT=''
while (($#)); do
  case "$1" in
    --database) (($# >= 2)) || usage; DB_NAME="$2"; shift 2 ;;
    --output) (($# >= 2)) || usage; OUTPUT="$2"; shift 2 ;;
    *) usage ;;
  esac
done
[[ -n "$DB_NAME" && -n "$OUTPUT" && "$OUTPUT" = /* ]] || usage
[[ ! -e "$OUTPUT" ]] || { echo 'Backup output already exists; choose a new destination.' >&2; exit 1; }

ROOT="$(git rev-parse --show-toplevel)"
TEMPLATE_ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
mkdir -p "$(dirname "$OUTPUT")"
OUTPUT_PARENT="$(cd "$(dirname "$OUTPUT")" && pwd -P)"
case "$OUTPUT_PARENT/$(basename "$OUTPUT")" in
  "$ROOT"|"$ROOT"/*) echo 'Refusing to place a database export inside the Git repository.' >&2; exit 1 ;;
esac
[[ "$PWD" = "$TEMPLATE_ROOT" ]] || { echo "Run this command from $TEMPLATE_ROOT after checking the wrangler.toml target." >&2; exit 1; }
CONFIG_DB="$(python3 -c 'import tomllib; print(tomllib.load(open("wrangler.toml", "rb"))["d1_databases"][0]["database_name"])')"
[[ "$CONFIG_DB" = "$DB_NAME" ]] || { echo 'The supplied database name does not match wrangler.toml; refusing remote export.' >&2; exit 1; }
python3 scripts/validate-provisioning.py wrangler.toml

[[ -w "$OUTPUT_PARENT" ]] || { echo 'Backup destination is not writable.' >&2; exit 1; }
echo "Exporting the complete D1 shard '$DB_NAME' to a private local file; all tenants in that shard are included."
npx wrangler d1 export "$DB_NAME" --remote --output "$OUTPUT" >/dev/null
chmod 600 "$OUTPUT"
node scripts/verify-d1-export.mjs "$OUTPUT"
echo 'Store this file only in an approved encrypted backup location. Do not commit it or upload it as a GitHub Actions artifact.'
