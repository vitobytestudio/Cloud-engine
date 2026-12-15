# Hybrid D1 and PostgreSQL tenant-data backend

D1 remains the control plane for merchant identity, authentication, subscriptions, store registry, and shard assignments. Each D1 `data_shards` row now selects its tenant-data backend (`d1` or `postgres`). The default is `d1`, so existing shard assignments stay on D1; new registrations can be assigned to a PostgreSQL shard only when its Hyperdrive binding is configured and the shard is marked ready. PostgreSQL access uses the Worker-only `TENANT_POSTGRES` binding; never put a database URI in `[vars]`, source files, GitHub Actions output, or chat.

## Safe rollout sequence

1. Create a **separate, disposable, non-production** PostgreSQL project on a plan you have confirmed is free. Do not point these steps at a production project. Check the provider's current storage, compute, inactivity/pause, backup, and egress limits first; a free tier is for evaluation, not a capacity/SLA guarantee.
2. Apply `database/postgres/migrations/0001_tenant_data.sql`, then `0002_runtime_role.sql`, using the provider SQL editor or another secret-safe channel. The migrations create the partitioned tenant schema and a non-login `sayyer_app` role. Create a dedicated least-privilege `LOGIN INHERIT` role through the provider's secret-safe interface and grant it membership in `sayyer_app` (do not set `NOINHERIT`). The Worker connects as this login and receives only the group role's grants. Never use the project owner/superuser for the Worker.
3. Create a Cloudflare Hyperdrive configuration targeting that disposable project. Put the database URI only in Cloudflare's protected Hyperdrive configuration; do not pass it as a Wrangler variable. Record the Hyperdrive configuration ID (not the URI) for the Worker binding. Verify Hyperdrive and the database are both on acceptable free plans before connecting them.
4. In the chosen Worker environment, generate Wrangler configuration with `SAYYER_POSTGRES_SHARD_APPROVED=yes`, `SAYYER_INITIAL_TENANT_SHARD_KEY=sayyer-postgres-primary`, and `CLOUDFLARE_HYPERDRIVE_ID=<configuration-id>`. The generator rejects a missing/invalid ID and accepts no database URI. Keep `CONTROL_PLANE_DB` bound to D1. Add the PostgreSQL shard to D1 only after Hyperdrive and its least-privilege login pass the remote smoke test; existing `d1` shard rows remain unchanged. New signups are routed only to the configured ready shard.
5. Run `npm run check` for deterministic PGlite coverage. Then run a separate disposable-environment smoke test that verifies migrations, tenant isolation, and register/product/sale/purchase/void flows through the Worker. Use synthetic records only, and delete the disposable resources after collecting results. The repository's tests do not claim that a live provider connection has been verified.
6. Compare latency, error rates, storage, and actual provider billing/usage for the full trial period before proposing any migration. Do not infer monthly capacity from D1 `rows_written` or turn a synthetic benchmark into a guaranteed quota. A D1-to-PostgreSQL data migration is not included; no existing tenant data is copied by this backend switch.

## Production ownership and cutover gate

The intended hybrid split is documented in `PRODUCTION-ROLLOUT-PLAN.md`: D1 owns merchant identity, authentication, subscriptions, control-plane state, and shard assignment; Supabase PostgreSQL through Hyperdrive owns tenant inventory and transactional records. Supabase is not called directly by the browser. The Supabase project and Hyperdrive already exercised for this work are non-production only.

Routing is now per shard rather than a Worker-wide switch. Existing assignments keep the migration default `backend='d1'`; the production deployment can add a separate `sayyer-postgres-primary` shard for new tenants without copying or rewriting existing tenant rows. D1 continues to own each store identity and the authoritative shard assignment. If a shard is marked `draining`, current tenants continue using its configured backend while new registrations stop using it.

`npm run check` exercises the repository against local PostgreSQL-compatible fixtures. The managed Hyperdrive workflow separately verifies least-privilege role/RLS behavior and a remote synthetic transaction. Neither is a production capacity/SLA guarantee. Existing D1 tenant data is intentionally retained on its original shard; a future move requires a separate verified per-tenant migration and reconciliation procedure.

## Current boundaries

- D1 remains the default backend; every existing production shard retains `backend='d1'` unless deliberately reassigned.
- Merchant reads, analytics, and tenant-data actions resolve the backend from the authenticated store's D1 shard assignment. Store settings, authentication, merchant identity, and control-plane state remain in D1.
- The runtime role is subject to forced row-level security and transaction-local tenant context. Keep the tenant ID sourced from the authenticated session, never from request input.
- Local automated tests use PGlite and do not contact any provider. Wrangler local config intentionally has no database credentials or Hyperdrive ID.
- No live PostgreSQL connection, data copy, production write, or production deployment was performed for this change.
