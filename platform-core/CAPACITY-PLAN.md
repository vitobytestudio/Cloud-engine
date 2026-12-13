# Merchant capacity plan — D1 control plane + PostgreSQL transactions

## Decision

- Keep D1 for low-volume control-plane data: merchant identities, subscriptions, and provider/shard assignments.
- Put high-volume commercial records (invoice headers/lines, product stock, inventory ledger, and transaction audit) in managed PostgreSQL through Cloudflare Hyperdrive.
- Do not split one invoice's header, lines, or stock effects across databases. Use one PostgreSQL transaction under a verified `tenant_id` context.
- Do not impose an artificial per-merchant invoice quota.
- PostgreSQL is shared and tenant-isolated. Start with hash partitions by tenant; add physical PostgreSQL shards only when measured limits justify them.

## Account facts and D1 limits

- The user's current setup relies on D1 and shares its account-level capacity with the existing D1 databases in both Cloudflare accounts, except for the treasury database, which is out of scope and must not be touched. Treat each Cloudflare account's quotas separately; do not assume capacity can be pooled across accounts.
- D1 write allowances are account-wide within each account. Additional D1 databases can distribute per-database size and execution pressure, but do not multiply the account's daily write allowance. The actual remaining allowance depends on plan and current usage in each account and must be checked before setting a daily target.
- The current D1 invoice path changes about `3 × line_count + 3` logical rows per invoice (12 at 3 lines; 123 at 40 lines). The earlier arithmetic of 8,333/813 invoices against a hypothetical 100,000/day limit is **not a capacity estimate**: managed D1 run `49160054727` reported 2,020 `rows_written` across 25 transaction-shaped samples, while the application-level logical count was 855. These counters differ, and the available account token could not read the Cloudflare subscription/plan endpoint (HTTP 403). Do not use the logical formula or assume Free/Paid quotas to set merchant limits until billing-plan access and a per-operation D1 metric breakdown are confirmed.
- Bounded managed-D1 follow-up run `49161891203` passed on a temporary database: 20 synthetic merchants, 670 total operations (603 three-line, 67 forty-line; 33 or 34 operations per merchant in this run), 40,023 D1-reported row writes and 15,075 reads. The integrity check passed and cleanup verified the temporary database was removed. With the 1,000-row migration reserve and 500-row final-batch margin, the reported conservative bound was 41,523 against the user's 50,000-row ceiling. This was sequential Wrangler traffic, not a month-long simulation, concurrency test, Worker-latency measurement, production-capacity guarantee, or defensible monthly per-merchant limit; the account plan remained unavailable (HTTP 403).
- Local D1-schema storage smoke test: `npm run benchmark:d1-storage-local --prefix platform-core` wrote synthetic data for 300 merchants, 3,000 invoices × 3 lines and 50 invoices × 40 lines. It verified 3,050 invoices, 11,000 lines and 11,000 stock movements. Local SQLite file growth was 1,931 bytes per 3-line invoice and 19,251 bytes per 40-line invoice. These are local SQLite estimates, not remote D1 storage measurements; they cannot establish current free space or exact D1 capacity.

## PostgreSQL schema and security foundation

- Migration: `database/postgres/migrations/0001_tenant_data.sql`.
- Existing application/shard identifiers are opaque text values (the local D1 schema validates tenant IDs as 8–64 characters), not UUIDs. PostgreSQL therefore keeps `tenant_id`, product, invoice, and related record IDs as `TEXT` rather than introducing an incompatible UUID cast.
- Eight tenant-owned high-volume tables use 16 hash partitions each. Composite tenant keys and foreign keys keep invoices, lines, stock, movements, and audit attached to the same merchant.
- Forced row-level security covers tenant tables and all partitions. Every transaction must set server-authenticated `app.tenant_id` with transaction-local `set_config(..., true)`. An absent context sees no merchant rows.
- Runtime database role must be non-superuser, non-owner, and `NOBYPASSRLS`; migrations use a separate privileged role.
- `database/postgres/repository.js` persists a sale or purchase with one explicit transaction and bulk line/stock/ledger statements. Failure rolls back the entire invoice.

## Tests run locally

- PostgreSQL-engine schema/RLS test: passed. It checks 16 partitions per table, missing-context denial, cross-tenant invisibility/rejection, local-context reset, and atomic sale/purchase plus stock/audit changes.
- Reproducible local benchmark: `npm run benchmark:postgres-capacity --prefix platform-core`.
- Latest PGlite (local PostgreSQL WASM) sample: 300 synthetic merchants, 3,000 invoices × 3 lines, plus 50 invoices × 40 lines; verified 3,050 invoices and 11,000 lines. The repository changed 42,150 logical rows in 19.2 seconds locally; the mixed sample measured 159.03 invoices/second, with p95 latency of 8.20 ms for ordinary invoices and 32.74 ms for 40-line invoices. Table/index growth was 10,002,432 bytes for the 3-line sample (3,334 bytes/invoice) and 1,736,704 bytes for the 40-line sample (34,734 bytes/invoice); combined growth was 11,739,136 bytes, about 3.85 KiB per invoice across the mixed sample.
- These local results validate correctness and establish a schema baseline only. They are not a managed-PostgreSQL/Hyperdrive throughput guarantee: they omit network latency, real connection pooling, multi-process concurrency, provider hardware, and production burst patterns. Do not multiply local invoices/second to claim a production merchant limit.

## Safe implementation gates

1. Build the Hyperdrive connection/repository into the Worker and test it against a non-production managed PostgreSQL instance; keep production on D1 until the complete repository is ready.
2. Provision a managed PostgreSQL instance/Hyperdrive connection with a least-privileged runtime role. Never put connection strings or passwords in chat or Git.
3. Export D1 tenant data to staging, migrate per tenant, and compare invoices, lines, products, movements, and audit counts/checksums.
4. Load test 300 merchants × 1,000 invoices/day, then 500 merchants × 1,000/day, including 40-line invoices and bursts. Measure p95/p99 latency, pool/CPU/storage, and billed usage.
5. Test backup, restore, and rollback before cutover. Keep production unchanged until the staging migration and load gates pass; do not silently dual-write.
