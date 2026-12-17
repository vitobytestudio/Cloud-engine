# Proactive D1 write budget (staged; no production activation)

The control plane can hold one account-wide `d1_write_budget` row. A separate GitHub Actions meter can read Cloudflare's per-database `rows_written_24h` metadata, sum the inventory, and refresh that row. A missing database measurement makes the snapshot `unknown`; a Worker sample older than ten minutes is also `unknown`.

## Decision policy

| Account rows written in rolling 24h | New registrations | Existing D1-assigned tenants |
| --- | --- | --- |
| `< 60,000` (`normal`) | Stable allocation among configured D1 bindings | Tenant-data writes allowed |
| `60,000–74,999` (`route_postgres`) | PostgreSQL only, after verifying the ready Hyperdrive shard and invoice-batch/return schema | Keep existing D1 assignment; tenant-data writes remain allowed |
| `>= 75,000` (`pause_d1`) | PostgreSQL only, if the readiness check passes | Tenant-data mutations return retryable `503`; reads and assignments are unchanged |
| Missing, stale, invalid, or incomplete telemetry (`unknown`) | PostgreSQL only, if ready; otherwise registration fails closed | Tenant-data mutations return retryable `503`; reads and assignments are unchanged |

The meter currently uses 60,000 / 75,000 / 100,000 as provisional route, pause, and planning-limit values. The 15,000-row space between route and pause is deliberate room for non-invoice writes and the five-minute sampling cadence. These numbers are operational guardrails, not a provider limit or a substitute for reviewing the account's current plan and write profile. Recalibrate them before any production activation using current Cloudflare terms and observed non-invoice traffic.

## Safety and rollout

- No existing assignment or tenant data is migrated or rewritten. Existing D1 tenants are never silently moved to PostgreSQL.
- Existing D1 reads, login, and account access remain available when writes are paused. The pause applies to tenant-data mutation paths and invoice-batch submission.
- The meter workflow is scheduled every five minutes but intentionally does nothing unless repository secret `SAYYER_D1_WRITE_BUDGET_METER_ENABLED` is explicitly set to `enabled`. The script is a production metadata reader and writes one summary row to the production control plane; do not enable it until the Control Plane migration is separately approved and deployed.
- The production workflow still requires an explicit manual `confirm_invoice_batch_migrations=true` approval before migrations/deploy. Changing this code or passing isolated tests is not production authorization.
- Validate against isolated D1 and PostgreSQL resources first. Then review backup/restore, Hyperdrive capacity, schema grants, SLA, thresholds and alerting. Only after a separate explicit approval should the migration, Worker, and opt-in meter be activated.

## Implementation/test entry points

- `database/d1-write-budget.js`: classification, freshness, and fail-closed write decisions.
- `database/control-plane-migrations/0009_d1_write_budget.sql`: additive table/default row; preserves current shard assignments.
- `scripts/update-d1-write-budget.mjs`: read-only per-database metadata collection plus one control-plane state upsert; never run against production during validation.
- `npm run test:d1-write-budget`, `npm run test:postgres-invoice-batch`, and `npm run check`.
