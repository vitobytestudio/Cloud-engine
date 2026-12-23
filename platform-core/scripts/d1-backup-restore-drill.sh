#!/usr/bin/env bash
set -euo pipefail
umask 077

: "${CLOUDFLARE_API_TOKEN:?Cloudflare API token is required}"
: "${CLOUDFLARE_ACCOUNT_ID:?Cloudflare account ID is required}"
: "${GITHUB_RUN_ID:?GitHub run ID is required}"

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root"
temp_dir="$(mktemp -d "${RUNNER_TEMP:-/tmp}/sayyer-d1-drill.XXXXXX")"
drill_id="$(tr -d '-' </proc/sys/kernel/random/uuid)"
control_name="sayyer-drill-control-${drill_id}"
tenant_name="sayyer-drill-tenant-${drill_id}"
control_created="$temp_dir/control-created"
tenant_created="$temp_dir/tenant-created"

cleanup() {
  local original_status=$?
  local control_delete_status=0
  local tenant_delete_status=0
  set +e
  if [[ -f "$control_created" ]]; then
    npx --yes wrangler@4.173.1 d1 delete "$control_name" --skip-confirmation >/dev/null 2>&1
    control_delete_status=$?
  fi
  if [[ -f "$tenant_created" ]]; then
    npx --yes wrangler@4.173.1 d1 delete "$tenant_name" --skip-confirmation >/dev/null 2>&1
    tenant_delete_status=$?
  fi
  rm -rf "$temp_dir"
  if [[ "$control_delete_status" -ne 0 || "$tenant_delete_status" -ne 0 ]]; then
    echo '::error::Isolated restore-drill cleanup failed; inspect the uniquely named temporary D1 databases.'
    [[ "$original_status" -ne 0 ]] || original_status=1
  elif [[ "$original_status" -eq 0 ]]; then
    echo '::notice title=Temporary database cleanup::Both isolated D1 copies and local files were removed.'
  fi
  exit "$original_status"
}
trap cleanup EXIT

run_logged() {
  local label="$1"
  local logfile="$2"
  shift 2
  echo "::group::${label}"
  if ! "$@" >"$logfile" 2>&1; then
    echo "::error::${label} failed. Detailed command output was withheld to avoid exposing account or database metadata."
    echo '::endgroup::'
    return 1
  fi
  echo '::endgroup::'
}

create_database() {
  local name="$1"
  local binding="$2"
  local logfile="$3"
  local created_marker="$4"
  local list_json="$temp_dir/${name}-database-list.json"
  local list_log="$temp_dir/${name}-database-list.log"
  if ! npx --yes wrangler@4.173.1 d1 create "$name" --binding "$binding" >"$temp_dir/${name}-create.out" 2>"$logfile"; then
    # A transport error can happen after a provider-side create. Mark an exact-name
    # match for cleanup, but never delete an unverified database.
    local inventory_summary='unavailable'
    if npx --yes wrangler@4.173.1 d1 list --json >"$list_json" 2>"$list_log"; then
      inventory_summary="$(node --input-type=module - "$list_json" "$name" <<'NODE'
import { readFileSync } from 'node:fs';
try {
  const list = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  if (!Array.isArray(list)) throw new Error();
  const matches = list.filter(database => database?.name === process.argv[3]).length;
  process.stdout.write(`database_count=${list.length};exact_name_matches=${matches}`);
  process.exit(matches === 1 ? 0 : 1);
} catch { process.exit(2); }
NODE
      )" || {
        local inventory_status=$?
        if [[ "$inventory_status" -eq 1 ]]; then
          : # Inventory was read, but no unique partial create was found.
        else
          inventory_summary='unavailable'
        fi
      }
      if [[ "$inventory_summary" != 'unavailable' && "$inventory_summary" == *'exact_name_matches=1' ]]; then
        touch "$created_marker"
        echo '::notice title=Restore drill cleanup::A failed create response left one exact-name isolated database; cleanup was armed.' >&2
      fi
    fi
    DRILL_INVENTORY_SUMMARY="$inventory_summary" node --input-type=module - "$logfile" <<'NODE'
import { readFileSync } from 'node:fs';
const text = readFileSync(process.argv[2], 'utf8');
const http = text.match(/(?:HTTP|status)(?:\s+code)?\s*[:=]?\s*(\d{3})/iu)?.[1] ?? 'unknown';
const category = /quota|limit|maximum|too many/iu.test(text) ? 'account_limit'
  : /unauthori[sz]ed|permission|access denied|forbidden/iu.test(text) ? 'authorization'
    : /rate.?limit|429/iu.test(text) ? 'rate_limited'
      : /timeout|network|ECONN|fetch failed/iu.test(text) ? 'network'
        : 'provider_rejected_or_cli_error';
const inventory = process.env.DRILL_INVENTORY_SUMMARY ?? 'unavailable';
console.error(`::error::Could not create an isolated D1 database for the restore drill (category=${category}; http=${http}; inventory=${inventory}). Raw provider output withheld.`);
NODE
    return 1
  fi
  touch "$created_marker"
  if ! npx --yes wrangler@4.173.1 d1 list --json >"$list_json" 2>"$list_log"; then
    echo '::error::Could not identify the newly created isolated D1 database.' >&2
    return 1
  fi
  node --input-type=module - "$list_json" "$name" <<'NODE'
import { readFileSync } from 'node:fs';
const databases = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const matches = databases.filter(db => db?.name === process.argv[3]);
const id = matches.length === 1 ? (matches[0].uuid ?? matches[0].database_id) : undefined;
if (typeof id !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(id)) {
  throw new Error('Could not uniquely identify the temporary D1 database.');
}
process.stdout.write(id);
NODE
}

# This drill deliberately uses only synthetic data. Production databases are not exported,
# read, migrated, restored, or modified by this workflow.
control_id="$(create_database "$control_name" SAYYER_DRILL_CONTROL "$temp_dir/control-create.log" "$control_created")"
tenant_id="$(create_database "$tenant_name" SAYYER_DRILL_TENANT "$temp_dir/tenant-create.log" "$tenant_created")"

cat >"$temp_dir/control.toml" <<EOF
name = "sayyer-d1-drill-control"
compatibility_date = "2026-11-29"
[[d1_databases]]
binding = "SAYYER_DRILL_CONTROL"
database_name = "$control_name"
database_id = "$control_id"
migrations_dir = "$root/database/control-plane-migrations"
EOF
cat >"$temp_dir/tenant.toml" <<EOF
name = "sayyer-d1-drill-tenant"
compatibility_date = "2026-11-29"
[[d1_databases]]
binding = "SAYYER_DRILL_TENANT"
database_name = "$tenant_name"
database_id = "$tenant_id"
migrations_dir = "$root/database/tenant-shard-migrations"
EOF

run_logged 'Apply control-plane schema migrations to isolated synthetic D1' "$temp_dir/control-migrations.log" \
  npx --yes wrangler@4.173.1 d1 migrations apply SAYYER_DRILL_CONTROL --remote --config "$temp_dir/control.toml" --force
run_logged 'Apply tenant schema migrations to isolated synthetic D1' "$temp_dir/tenant-migrations.log" \
  npx --yes wrangler@4.173.1 d1 migrations apply SAYYER_DRILL_TENANT --remote --config "$temp_dir/tenant.toml" --force

run_logged 'Create synthetic restore markers in isolated D1 copies' "$temp_dir/seed.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_CONTROL --remote --config "$temp_dir/control.toml" \
    --command "CREATE TABLE sayyer_restore_probe (id TEXT PRIMARY KEY); INSERT INTO sayyer_restore_probe VALUES ('baseline-control');" --yes
run_logged 'Create synthetic tenant restore marker' "$temp_dir/seed-tenant.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_TENANT --remote --config "$temp_dir/tenant.toml" \
    --command "CREATE TABLE sayyer_restore_probe (id TEXT PRIMARY KEY); INSERT INTO sayyer_restore_probe VALUES ('baseline-tenant');" --yes

bookmark() {
  local database="$1"
  local config="$2"
  local output="$3"
  local log="$4"
  echo "::group::Capture Time Travel bookmark for isolated ${database}"
  if ! npx --yes wrangler@4.173.1 d1 time-travel info "$database" --config "$config" --json >"$output" 2>"$log"; then
    echo '::error::Could not capture a Time Travel bookmark for an isolated D1 database.'
    echo '::endgroup::'
    return 1
  fi
  echo '::endgroup::'
  node --input-type=module - "$output" <<'NODE'
import { readFileSync } from 'node:fs';
const result = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (typeof result?.bookmark !== 'string' || !result.bookmark) {
  throw new Error('Cloudflare returned no Time Travel bookmark for the isolated database.');
}
NODE
}
bookmark SAYYER_DRILL_CONTROL "$temp_dir/control.toml" "$temp_dir/control-bookmark.json" "$temp_dir/control-bookmark.log"
bookmark SAYYER_DRILL_TENANT "$temp_dir/tenant.toml" "$temp_dir/tenant-bookmark.json" "$temp_dir/tenant-bookmark.log"

run_logged 'Write post-bookmark synthetic change to control-plane test copy' "$temp_dir/control-probe.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_CONTROL --remote --config "$temp_dir/control.toml" \
    --command "INSERT INTO sayyer_restore_probe VALUES ('post-bookmark-control');" --yes
run_logged 'Write post-bookmark synthetic change to tenant test copy' "$temp_dir/tenant-probe.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_TENANT --remote --config "$temp_dir/tenant.toml" \
    --command "INSERT INTO sayyer_restore_probe VALUES ('post-bookmark-tenant');" --yes

restore_from_bookmark() {
  local database="$1"
  local config="$2"
  local bookmark_file="$3"
  local label="$4"
  local log="$5"
  local value
  value="$(node --input-type=module - "$bookmark_file" <<'NODE'
import { readFileSync } from 'node:fs';
const result = JSON.parse(readFileSync(process.argv[2], 'utf8'));
process.stdout.write(result.bookmark);
NODE
)"
  run_logged "Restore isolated ${label} D1 copy to its synthetic bookmark" "$log" \
    npx --yes wrangler@4.173.1 d1 time-travel restore "$database" --config "$config" --bookmark "$value" --json
}
restore_from_bookmark SAYYER_DRILL_CONTROL "$temp_dir/control.toml" "$temp_dir/control-bookmark.json" control "$temp_dir/control-restore.log"
restore_from_bookmark SAYYER_DRILL_TENANT "$temp_dir/tenant.toml" "$temp_dir/tenant-bookmark.json" tenant "$temp_dir/tenant-restore.log"

verify_json() {
  local label="$1"
  local output="$2"
  local log="$3"
  shift 3
  echo "::group::${label}"
  if ! "$@" >"$output" 2>"$log"; then
    echo "::error::${label} failed; command output was withheld to avoid exposing database metadata."
    echo '::endgroup::'
    return 1
  fi
  echo '::endgroup::'
}
verify_json 'Verify control-plane synthetic restore state' "$temp_dir/control-result.json" "$temp_dir/control-verify.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_CONTROL --remote --config "$temp_dir/control.toml" \
    --command "SELECT COUNT(*) AS probe_rows FROM sayyer_restore_probe WHERE id='baseline-control'; SELECT COUNT(*) AS rolled_back_rows FROM sayyer_restore_probe WHERE id='post-bookmark-control';" --json
verify_json 'Verify tenant synthetic restore state' "$temp_dir/tenant-result.json" "$temp_dir/tenant-verify.log" \
  npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_TENANT --remote --config "$temp_dir/tenant.toml" \
    --command "SELECT COUNT(*) AS probe_rows FROM sayyer_restore_probe WHERE id='baseline-tenant'; SELECT COUNT(*) AS rolled_back_rows FROM sayyer_restore_probe WHERE id='post-bookmark-tenant';" --json

node --input-type=module - "$temp_dir/control-result.json" "$temp_dir/tenant-result.json" <<'NODE'
import { readFileSync } from 'node:fs';
for (const filename of process.argv.slice(2)) {
  const payload = JSON.parse(readFileSync(filename, 'utf8'));
  const baseline = payload?.[0]?.results?.[0];
  const postBookmark = payload?.[1]?.results?.[0];
  if (baseline?.probe_rows !== 1 || postBookmark?.rolled_back_rows !== 0) {
    throw new Error('Isolated D1 Time Travel verification failed; no database values were printed.');
  }
}
console.log('::notice title=Isolated D1 Time Travel drill::Both temporary databases restored to bookmarks; synthetic pre-bookmark data remained and post-bookmark writes were rolled back. Production data was not exported or modified.');
NODE
