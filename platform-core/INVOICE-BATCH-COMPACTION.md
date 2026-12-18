# D1 invoice-batch compaction

## Implemented server contract

`POST /api/merchant/invoices/batch` is the D1 merchant sync contract. It requires the authenticated merchant cookie and CSRF token. The request body is bounded to 1,000,000 bytes and accepts 1–400 invoices, each with a stable `invoiceId`, `type` (`sale` or `purchase`), ISO timestamp, and 1–40 unique product lines; the whole batch may touch at most 100 distinct products. Each line carries only `productId`, positive integer `quantity`, and nonnegative integer `unitPriceMinor`; the server looks up product names and cost snapshots itself. The body also carries `batchId`, `requestId`, and the tenant's `baseRevision`.

The server stores all invoice headers and item snapshots for the batch in one immutable `tenant_invoice_batches` JSON row. It aggregates stock deltas in memory per product, validates the ordered invoice sequence against running stock, and updates only products whose net stock or final purchase cost changes. Revision and the concurrency write token are stored together on `tenant_state`, avoiding a separate durable guard-table write. The invoice lines plus immutable return markers are the compact inventory ledger; `listD1InventoryLedger` reconstructs sale, purchase, and return movements alongside legacy physical `inventory_movements` rows. Compact invoices do not create normalized header/item rows, per-line movement rows, per-invoice audit rows, or per-batch write-guard rows—the batch payload retains invoice IDs, line/product/price/cost snapshots, actor IDs, and the request ID as the immutable audit source. A stable request ID plus SHA-256 fingerprint makes exact retries return the original acknowledgement; reusing an ID for different content returns 409. The tenant-state token fences dependent statements so a stale concurrent request cannot accidentally commit when a different request advanced the revision. `0004_batch_write_fence_on_tenant_state.sql` adds the token column before deploying this write shape to existing D1 shards.

Example request body (plus the authenticated merchant cookie, valid `Origin`, and `X-CSRF-Token`):

```json
{
  "baseRevision": 14,
  "batchId": "deviceA-batch-00000001",
  "requestId": "deviceA-request-00000001",
  "invoices": [{
    "invoiceId": "deviceA-sale-000001",
    "type": "sale",
    "occurredAt": "2026-11-29T12:30:00+01:00",
    "customerType": "retail",
    "items": [{ "productId": "product-001", "quantity": 2, "unitPriceMinor": 12500 }]
  }]
}
```

The normal response is `{ "ok": true, "duplicate": false, "revision": 15, "invoiceIds": ["deviceA-sale-000001"] }`; an exact replay has `duplicate: true`. `revision_conflict` and `stock_conflict` are 409 responses; refresh and reconcile instead of silently rebasing invoices. The client must reuse the exact complete body and IDs after a timeout.

## What rows this saves—and what it does not prove

The transport ceiling remains 1 MB, and the maximum batch count does not imply an expected or supported daily merchant volume: production D1 usage must be measured independently before rollout. For a batch of `N` invoices and `L` total lines, the old D1 invoice path wrote `N` headers, `L` line rows, `L` inventory-movement rows, `N` invoice audit rows, and updated the tenant revision once per invoice. The compact path writes one batch payload row, one per-tenant guard row, and one revision update; stock is updated once per distinct product in the batch. Thus it removes `2N + 2L` invoice/line/movement/audit inserts and reduces revision/product updates. For example, 20 invoices with one line each replace 80 inserts (headers, lines, movements, and per-invoice audit rows) with one batch insert and one combined revision/fence row. Stock updates are aggregated by product and now skip net-zero products whose cost is unchanged. The local SQLite integration fixture measures four changed rows for a two-line sale touching two products (revision/fence, two product rows, one batch row); the equivalent legacy SQL shape requires nine (one header, two lines, two movements, two product updates, one revision, one audit). A separate 20-invoice synthetic fixture touches 32 products but changes net stock on only 14, and verifies just 14 product rows change. These are structural SQLite row-change counts, not Cloudflare `rows_written` measurements. `npm run benchmark:invoice-batch-local` models the 1,000-merchant scenarios and lets you vary line count, batch size, and product catalog (`-- --lines 3 --products 40`); it is a deterministic calculator and accesses no Cloudflare resources. The manually dispatched `d1-capacity-probe` workflow runs `npm run benchmark:invoice-batch-d1-managed`, which applies current tenant migrations to a disposable managed D1, measures the compact invoice-batch write SQL using D1-reported `rows_written`, and deletes the temporary database. It also reads production D1 usage metadata only; it does not change production rows.

The disposable managed-D1 probe now breaks reported writes down by revision/fence, changed product rows, and compact payload; legacy invoice/item/movement/audit rows are explicitly zero. It also projects 500 invoices per merchant per day against advisory 60k/75k thresholds and the 100k planning budget. These account-wide projections remain invoice-only: other application writes, product churn, read load, and concurrency must be monitored separately. The product-row component depends on net distinct product changes, not merely distinct products mentioned in invoices; a worst-case batch in which every distinct product changes costs more than the balanced synthetic fixture.

Compact records are merged with legacy normalized invoices in merchant overview/activity and summary responses. Sales analytics include compact sales and omit voided sales. Existing normalized invoices remain readable and retain their old void path. Compact returns append one immutable void marker and reverse the original product quantities with return movements; they do not rewrite the invoice payload. If a tenant is routed to PostgreSQL, this endpoint currently returns `batch_sync_d1_only`; the existing single-invoice API remains available there. This optimization is specifically for D1's account-wide write budget.

## Storage and compatibility

- `0002_invoice_batch_storage.sql` adds the compact batch table; `0003_invoice_batch_returns.sql` adds a per-tenant write-token guard and compact return markers. Both are additive. They do not rewrite or delete legacy invoices.
- Reads combine legacy rows and compact rows. Summary totals and analytics evaluate JSON invoice lines in D1 so that reports reflect both formats. This avoids duplicating invoice/item rows, at the cost of scanning compact batch JSON for all-history summaries/trends; monitor read latency and D1 read consumption.
- Product balances stay in `products`. Legacy movements remain in `inventory_movements`; new compact movement events are reconstructed from `tenant_invoice_batches` plus `tenant_invoice_voids` by `listD1InventoryLedger`. The batch payload includes stable invoice IDs and item/product-name/price/cost snapshots. The D1 loader, report aggregation, void path, logical ledger, and backup verifier recognize compact rows.
- Exports made before migration remain valid legacy-only backups. New exports must include the migrated schema, batch table, void markers, guard rows, and normalized ledgers. `node scripts/verify-tenant-shard-export.mjs <wrangler-export.sql>` checks SQLite integrity, foreign keys, batch payload sizes/tenant references, duplicate invoice IDs, and void references in an isolated in-memory restore. Do not backfill or delete historical rows as part of rollout.

## Client contract and rollout boundary

The frontend is not present in this repository, so this change exposes and documents the server API contract but does not add a browser outbox. A client must persist the complete batch body before upload, reuse the exact `batchId`/`requestId`/payload after timeout, and keep local invoices until `{ok:true}`. On 409 revision conflict it must refresh state and present a conflict/merge flow; it must not silently rebase financial operations. The response returns the committed revision and acknowledged invoice IDs.

Historical pre-optimization managed-D1 probe `49911294218` measured 15,220 D1-reported `rows_written` across 8,000 synthetic invoices (400 batches of 20; 3 lines/invoice; 32 distinct products from a 40-product catalog; equal sales/purchases), or 38.05 rows/batch and 1.9025 rows/invoice. That run included one per-batch guard-row write and updated all 32 mentioned product rows, including net-zero products; it is not the expected result for the current SQL shape. The updated probe is disposable and reads production D1 metadata only; it does not migrate or write production invoice rows. The 60k routing and 75k pause numbers are now advisory only: no automatic PostgreSQL assignment or D1 write pause occurs at those thresholds. This repository still exposes a server API contract only—no merchant browser outbox/client was added. All capacity estimates exclude other account writes and do not establish production concurrency or plan-specific limits.
