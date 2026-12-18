# D1 write-budget telemetry (advisory; no automatic routing or pause)

The control plane stores one account-wide `d1_write_budget` row. A GitHub Actions meter can read Cloudflare's per-database `rows_written_24h` metadata, sum the inventory, and refresh that row. A missing database measurement makes the snapshot `unknown`; a Worker sample older than ten minutes is also `unknown`.

## Advisory thresholds and runtime behavior

| Account rows written in rolling 24h | Stored status | New registrations | Existing D1-assigned tenants |
| --- | --- | --- | --- |
| `< 60,000` | `normal` | Configured D1 bindings | Writes allowed |
| `60,000–74,999` | `route_postgres` (legacy label) | Stay on configured D1; no automatic PostgreSQL assignment | Writes allowed |
| `>= 75,000` | `pause_d1` (legacy label) | Stay on configured D1; no automatic PostgreSQL assignment | Writes allowed; alert/review only |
| Missing, stale, invalid, or incomplete telemetry | `unknown` | Stay on configured D1; fail explicitly only if no ready D1 binding exists | Writes allowed; alert/review only |

The 60k, 75k, and 100k values are account-level planning signals, not provider guarantees. The `route_postgres` status string remains only because older control-plane schemas encode it; runtime does not route to another backend or return a threshold-triggered 503. Operators must monitor account usage and plan limits and decide capacity changes before the provider limit is reached; the planning ceiling is not a promise that workloads under it are safe.

## Safety and rollout

- No existing assignment or tenant data is migrated or rewritten by this meter.
- A D1 threshold or telemetry outage does not abruptly halt merchant writes. If Cloudflare's actual service limit is reached, provider-side errors can still occur; this advisory code is not a substitute for capacity monitoring.
- The production deploy preflight still requires a fresh complete measurement, but threshold status itself no longer blocks deploy. Unknown/incomplete telemetry is not written over a prior good control-plane sample.
- The meter workflow is gated by repository secret `SAYYER_D1_WRITE_BUDGET_METER_ENABLED=enabled`. The script reads production usage metadata and writes one summary row to the control plane; do not enable it until that control-plane migration is separately approved and deployed.
- The production workflow still requires explicit manual approval before applying migrations/deploying. This code change and isolated tests do not themselves authorize a production migration or deployment.
- Validate the additive tenant schema migration on disposable D1 first; separately review backups, restore behavior, actual usage, and Cloudflare plan limits before production rollout.

## Implementation/test entry points

- `database/d1-write-budget.js`: advisory classification and always-available D1 writes.
- `database/tenant-data-backend.js`: stable D1 allocation at every advisory budget state; does not assign new tenants to PostgreSQL.
- `database/tenant-shard-migrations/0004_batch_write_fence_on_tenant_state.sql`: folds the batch-write token into the tenant revision row.
- `scripts/update-d1-write-budget.mjs`: metadata collection plus a control-plane state upsert.
- `npm run test:d1-write-budget`, `npm run test:invoice-batch`, and `npm run check`.
