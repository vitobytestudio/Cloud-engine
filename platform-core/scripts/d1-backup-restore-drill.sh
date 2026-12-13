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
drill_config="$temp_dir/wrangler.drill.toml"
control_created=false
tenant_created=false

cleanup() {
  local original_status=$?
  local control_delete_status=0
  local tenant_delete_status=0
  set +e
  if [[ "$control_created" == true ]]; then
    npx --yes wrangler@4.173.1 d1 delete "$control_name" --skip-confirmation >/dev/null 2>&1
    control_delete_status=$?
  fi
  if [[ "$tenant_created" == true ]]; then
    npx --yes wrangler@4.173.1 d1 delete "$tenant_name" --skip-confirmation >/dev/null 2>&1
    tenant_delete_status=$?
  fi
  rm -f "$root/wrangler.production.generated.toml"
  rm -rf "$temp_dir"
  if [[ "$control_delete_status" -ne 0 || "$tenant_delete_status" -ne 0 ]]; then
    echo '::error::The isolated restore-drill database cleanup did not complete; inspect the uniquely named temporary D1 databases.'
    [[ "$original_status" -ne 0 ]] || original_status=1
  elif [[ "$original_status" -eq 0 ]]; then
    echo '::notice title=Temporary database cleanup::Both isolated D1 copies and local dump files were removed.'
  fi
  exit "$original_status"
}
trap cleanup EXIT

# Never let a diagnostic run create or replace a missing production database.
node scripts/prepare-cloudflare-production.mjs --resolve-only >/dev/null

for database in sayyer-control-plane sayyer-tenant-shard-primary; do
  bookmark_file="$temp_dir/${database}-production-bookmark.json"
  if ! npx --yes wrangler@4.173.1 d1 time-travel info "$database" \
    --config wrangler.production.generated.toml --json >"$bookmark_file" 2>"$temp_dir/${database}-bookmark.log"; then
    echo '::error::Cloudflare D1 did not provide a production Time Travel bookmark.'
    exit 1
  fi
  node --input-type=module - "$bookmark_file" <<'NODE'
import { readFileSync } from 'node:fs';
const payload = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (typeof payload?.bookmark !== 'string' || payload.bookmark.length === 0) {
  throw new Error('D1 Time Travel returned no bookmark.');
}
NODE
done

if ! npx --yes wrangler@4.173.1 d1 export sayyer-control-plane --remote \
  --config wrangler.production.generated.toml --output "$temp_dir/control-plane.sql" --skip-confirmation \
  >"$temp_dir/control-export.log" 2>&1; then
  echo '::error::Could not export the production control-plane D1 database.'
  exit 1
fi
if ! npx --yes wrangler@4.173.1 d1 export sayyer-tenant-shard-primary --remote \
  --config wrangler.production.generated.toml --output "$temp_dir/tenant-shard.sql" --skip-confirmation \
  >"$temp_dir/tenant-export.log" 2>&1; then
  echo '::error::Could not export the production tenant-shard D1 database.'
  exit 1
fi

create_database() {
  local name="$1"
  local binding="$2"
  local output
  local id
  if ! output="$(npx --yes wrangler@4.173.1 d1 create "$name" --binding "$binding" 2>&1)"; then
    echo '::error::Could not create an isolated D1 database for the restore drill.' >&2
    return 1
  fi
  id="$(printf '%s\n' "$output" | sed -nE 's/.*database_id = "([0-9a-fA-F-]{36})".*/\1/p' | tail -n 1)"
  if [[ ! "$id" =~ ^[0-9a-fA-F-]{36}$ ]]; then
    echo '::error::Cloudflare did not return a parseable temporary D1 identifier; refusing to continue.' >&2
    return 1
  fi
  printf '%s' "$id"
}

control_created=true
control_id="$(create_database "$control_name" SAYYER_DRILL_CONTROL)"
tenant_created=true
tenant_id="$(create_database "$tenant_name" SAYYER_DRILL_TENANT)"
cat >"$drill_config" <<EOF
name = "sayyer-d1-restore-drill"
compatibility_date = "2026-11-29"

[[d1_databases]]
binding = "SAYYER_DRILL_CONTROL"
database_name = "$control_name"
database_id = "$control_id"

[[d1_databases]]
binding = "SAYYER_DRILL_TENANT"
database_name = "$tenant_name"
database_id = "$tenant_id"
EOF

if ! npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_CONTROL --remote \
  --config "$drill_config" --file "$temp_dir/control-plane.sql" --yes \
  >"$temp_dir/control-restore.log" 2>&1; then
  echo '::error::Restoring the control-plane export into the isolated D1 copy failed.'
  exit 1
fi
if ! npx --yes wrangler@4.173.1 d1 execute SAYYER_DRILL_TENANT --remote \
  --config "$drill_config" --file "$temp_dir/tenant-shard.sql" --yes \
  >"$temp_dir/tenant-restore.log" 2>&1; then
  echo '::error::Restoring the tenant-shard export into the isolated D1 copy failed.'
  exit 1
fi

control_query="SELECT
  (SELECT COUNT(*) FROM schema_migrations) AS schema_migrations,
  (SELECT COUNT(*) FROM admin_accounts) AS admin_accounts,
  (SELECT COUNT(*) FROM stores) AS stores,
  (SELECT COUNT(*) FROM data_shards) AS data_shards,
  (SELECT COUNT(*) FROM store_shard_assignments) AS store_shard_assignments,
  (SELECT COUNT(*) FROM payment_verifications) AS payment_verifications,
  (SELECT COUNT(*) FROM subscriptions) AS subscriptions,
  (SELECT COUNT(*) FROM platform_audit_events) AS platform_audit_events,
  (SELECT COUNT(*) FROM admin_login_attempts) AS admin_login_attempts,
  (SELECT COUNT(*) FROM admin_totp_counters) AS admin_totp_counters,
  (SELECT COUNT(*) FROM merchant_accounts) AS merchant_accounts,
  (SELECT COUNT(*) FROM merchant_login_attempts) AS merchant_login_attempts,
  (SELECT COUNT(*) FROM ai_model_health) AS ai_model_health,
  (SELECT COUNT(*) FROM merchant_ai_daily_usage) AS merchant_ai_daily_usage;"
tenant_query="SELECT
  (SELECT COUNT(*) FROM schema_migrations) AS schema_migrations,
  (SELECT COUNT(*) FROM tenant_state) AS tenant_state,
  (SELECT COUNT(*) FROM products) AS products,
  (SELECT COUNT(*) FROM sales) AS sales,
  (SELECT COUNT(*) FROM sale_items) AS sale_items,
  (SELECT COUNT(*) FROM purchases) AS purchases,
  (SELECT COUNT(*) FROM purchase_items) AS purchase_items,
  (SELECT COUNT(*) FROM inventory_movements) AS inventory_movements,
  (SELECT COUNT(*) FROM sync_receipts) AS sync_receipts,
  (SELECT COUNT(*) FROM tenant_audit_events) AS tenant_audit_events;"

run_counts() {
  local database="$1"
  local config="$2"
  local query="$3"
  local output="$4"
  npx --yes wrangler@4.173.1 d1 execute "$database" --remote --config "$config" \
    --command "$query" --json >"$output" 2>/dev/null
}

verify_time_travel_restore() {
  local database="$1"
  local probe_table="$2"
  local query="$3"
  local label="$4"
  local bookmark_json="$temp_dir/${label}-bookmark.json"
  local bookmark_file="$temp_dir/${label}-bookmark.txt"
  local probe_result="$temp_dir/${label}-probe.json"
  local baseline_counts="$temp_dir/${label}-baseline-counts.json"
  local restored_counts="$temp_dir/${label}-restored-counts.json"

  if ! npx --yes wrangler@4.173.1 d1 time-travel info "$database" \
    --config "$drill_config" --json >"$bookmark_json" 2>"$temp_dir/${label}-bookmark.log"; then
    echo '::error::Could not obtain a bookmark for the isolated D1 restore drill.'
    return 1
  fi
  node --input-type=module - "$bookmark_json" "$bookmark_file" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs';
const payload = JSON.parse(readFileSync(process.argv[2], 'utf8'));
if (typeof payload?.bookmark !== 'string' || payload.bookmark.length === 0) {
  throw new Error('Temporary D1 database returned no Time Travel bookmark.');
}
writeFileSync(process.argv[3], payload.bookmark, { mode: 0o600 });
NODE
  run_counts "$database" "$drill_config" "$query" "$baseline_counts"
  if ! npx --yes wrangler@4.173.1 d1 execute "$database" --remote --config "$drill_config" \
    --command "CREATE TABLE $probe_table (id TEXT PRIMARY KEY); INSERT INTO $probe_table (id) VALUES ('synthetic-restore-probe');" \
    --yes >"$temp_dir/${label}-probe-write.log" 2>&1; then
    echo '::error::Could not write the synthetic marker into an isolated D1 copy.'
    return 1
  fi
  if ! npx --yes wrangler@4.173.1 d1 time-travel restore "$database" --config "$drill_config" \
    --bookmark "$(cat "$bookmark_file")" --json >"$temp_dir/${label}-restore.log" 2>&1; then
    echo '::error::Time Travel restore failed for an isolated D1 copy; production databases were not restored or modified.'
    return 1
  fi
  run_counts "$database" "$drill_config" "$query" "$restored_counts"
  run_counts "$database" "$drill_config" \
    "SELECT COUNT(*) AS probe_tables FROM sqlite_master WHERE type='table' AND name='$probe_table';" "$probe_result"
  node --input-type=module - "$baseline_counts" "$restored_counts" "$probe_result" <<'NODE'
import { readFileSync } from 'node:fs';
const readRow = file => {
  const payload = JSON.parse(readFileSync(file, 'utf8'));
  const row = payload?.[0]?.results?.[0];
  if (!row || typeof row !== 'object') throw new Error('D1 restore verification returned no result.');
  return row;
};
const baseline = readRow(process.argv[2]);
const restored = readRow(process.argv[3]);
if (Object.keys(baseline).length !== Object.keys(restored).length
  || Object.keys(baseline).some(key => baseline[key] !== restored[key])) {
  throw new Error('D1 row-count verification after restore failed; values are intentionally not printed.');
}
if (readRow(process.argv[4]).probe_tables !== 0) throw new Error('The synthetic post-bookmark marker survived restore.');
NODE
}

verify_time_travel_restore SAYYER_DRILL_CONTROL sayyer_restore_probe_control "$control_query" control
verify_time_travel_restore SAYYER_DRILL_TENANT sayyer_restore_probe_tenant "$tenant_query" tenant

echo '::notice title=Isolated backup and restore drill::Production D1 exports restored into temporary databases; Time Travel rolled back synthetic writes on both copies and all checked table counts matched pre-probe values. No record content or exact row counts were logged.'
