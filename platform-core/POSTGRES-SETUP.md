# PostgreSQL tenant-data backend (staged, not activated)

Cloud-engine keeps D1 as the default and uses it for the control plane. Tenant inventory, sales, purchases, audit rows, and tenant state can use PostgreSQL only when `TENANT_DATA_BACKEND=postgres` and the Worker has a Hyperdrive binding named `TENANT_POSTGRES`. The binding supplies `connectionString`; do not put a PostgreSQL URI in `[vars]`, source files, GitHub Actions output, or chat.

## Safe rollout sequence

1. Create a **separate, disposable, non-production** PostgreSQL project on a plan you have confirmed is free. Do not point these steps at a production project. Check the provider's current storage, compute, inactivity/pause, backup, and egress limits first; a free tier is for evaluation, not a capacity/SLA guarantee.
2. Apply `database/postgres/migrations/0001_tenant_data.sql`, then `0002_runtime_role.sql`, using the provider SQL editor or another secret-safe channel. The migrations create the partitioned tenant schema and a non-login `sayyer_app` role. Create a dedicated least-privilege `LOGIN INHERIT` role through the provider's secret-safe interface and grant it membership in `sayyer_app` (do not set `NOINHERIT`). The Worker connects as this login and receives only the group role's grants. Never use the project owner/superuser for the Worker.
3. Create a Cloudflare Hyperdrive configuration targeting that disposable project. Put the database URI only in Cloudflare's protected Hyperdrive configuration; do not pass it as a Wrangler variable. Record the Hyperdrive configuration ID (not the URI) for the Worker binding. Verify Hyperdrive and the database are both on acceptable free plans before connecting them.
4. In a **non-production Worker environment**, generate Wrangler configuration with `SAYYER_TENANT_DATA_BACKEND=postgres` and `CLOUDFLARE_HYPERDRIVE_ID=<configuration-id>` (the generator rejects a missing/invalid ID and accepts no database URI). It emits `TENANT_DATA_BACKEND=postgres` and the `TENANT_POSTGRES` Hyperdrive binding. Keep `CONTROL_PLANE_DB` bound to the non-production D1 control plane. Check that Hyperdrive is available within your free-plan constraints before creating or enabling the binding. Ensure its `data_shards` entry for `INITIAL_TENANT_SHARD_KEY` is `ready`; the tenant registry row is created in PostgreSQL. Do not enable this on the production Worker as part of this setup.
5. Run `npm run check` for deterministic PGlite coverage. Then run a separate disposable-environment smoke test that verifies migrations, tenant isolation, and register/product/sale/purchase/void flows through the Worker. Use synthetic records only, and delete the disposable resources after collecting results. The repository's tests do not claim that a live provider connection has been verified.
6. Compare latency, error rates, storage, and actual provider billing/usage for the full trial period before proposing any migration. Do not infer monthly capacity from D1 `rows_written` or turn a synthetic benchmark into a guaranteed quota. A D1-to-PostgreSQL data migration is not included; no existing tenant data is copied by this backend switch.

## Production ownership and cutover gate

The intended hybrid split is documented in `PRODUCTION-ROLLOUT-PLAN.md`: D1 owns merchant identity, authentication, subscriptions, control-plane state, and shard assignment; Supabase PostgreSQL through Hyperdrive owns tenant inventory and transactional records. Supabase is not called directly by the browser. The Supabase project and Hyperdrive already exercised for this work are non-production only.

The current `TENANT_DATA_BACKEND` setting is global to a Worker, not per-tenant. Existing tenant records in D1 have not been exported or copied to PostgreSQL. Enabling PostgreSQL on the production Worker before adding trusted per-tenant routing and a verified migration/reconciliation/rollback path would make existing tenant data appear missing. The production configuration generator now refuses PostgreSQL mode unless an explicit `SAYYER_POSTGRES_CUTOVER_APPROVED=yes` and valid Hyperdrive ID are supplied; the production workflow supplies neither and remains D1-backed.

`npm run check` exercises the repository against local PostgreSQL-compatible fixtures; the managed non-production workflow separately verifies role/RLS behavior and Hyperdrive connectivity. Neither check is a production data migration, a live production repository test, or a managed capacity guarantee. See the rollout plan for the required gates.

## Current boundaries

- D1 remains the default; existing production configurations remain unchanged.
- PostgreSQL reads, analytics, and merchant/agent tenant-data actions use the repository when the explicit backend flag is enabled. Store settings and authentication/control-plane state remain in D1.
- The runtime role is subject to forced row-level security and transaction-local tenant context. Keep the tenant ID sourced from the authenticated session, never from request input.
- Local automated tests use PGlite and do not contact any provider. Wrangler local config intentionally has no database credentials or Hyperdrive ID.
- No live PostgreSQL connection, data copy, production write, or production deployment was performed for this change.
