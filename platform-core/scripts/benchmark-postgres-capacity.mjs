import { performance } from 'node:perf_hooks';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { recordTenantInvoice } from '../database/postgres/repository.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = await readFile(path.join(root, 'database/postgres/migrations/0001_tenant_data.sql'), 'utf8');
const db = new PGlite();
const elapsedSamples = [];
const tenantCount = 300;
const ordinaryInvoices = 3_000; // 10 invoices per each of 300 synthetic tenants
const linesPerOrdinaryInvoice = 3;
const worstCaseInvoices = 50;
const worstCaseLines = 40;
const relationSizeSql = `SELECT COALESCE(sum(pg_total_relation_size(c.oid)), 0)::bigint AS bytes
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r'
    AND (c.relname IN ('tenant_state') OR c.relname ~ '^(products|sales|sale_items|purchases|purchase_items|inventory_movements|sync_receipts|tenant_audit_events)_p[0-9]{2}$')`;

try {
  await db.exec(schema);
  await db.exec(`CREATE ROLE sayyer_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
    GRANT USAGE ON SCHEMA public TO sayyer_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO sayyer_app;`);
  await db.query(`INSERT INTO tenant_state (tenant_id)
    SELECT 'merchant-' || lpad(merchant_number::text, 4, '0') FROM generate_series(1, $1) AS merchant_number`, [tenantCount]);
  await db.query(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
    SELECT 'merchant-' || lpad(merchant_number::text, 4, '0'),
      'product-' || lpad(product_number::text, 2, '0'),
      'Synthetic product ' || product_number, 1000, 500, 1000000
    FROM generate_series(1, $1) AS merchant_number
    CROSS JOIN generate_series(1, $2) AS product_number`, [tenantCount, worstCaseLines]);
  const baselineSize = Number((await db.query(relationSizeSql)).rows[0].bytes);
  await db.exec('SET ROLE sayyer_app');

  for (let invoice = 0; invoice < ordinaryInvoices; invoice += 1) {
    const merchantNumber = (invoice % tenantCount) + 1;
    const perMerchantSequence = Math.floor(invoice / tenantCount) + 1;
    const tenantId = `merchant-${String(merchantNumber).padStart(4, '0')}`;
    const started = performance.now();
    await recordTenantInvoice(db, {
      tenantId,
      type: 'sale',
      recordId: `bench-${String(merchantNumber).padStart(4, '0')}-${String(perMerchantSequence).padStart(4, '0')}`,
      idempotencyKey: `bench-idem-${String(merchantNumber).padStart(4, '0')}-${String(perMerchantSequence).padStart(4, '0')}`,
      occurredAt: '2026-11-29T12:00:00.000Z',
      createdBy: 'capacity-benchmark',
      items: Array.from({ length: linesPerOrdinaryInvoice }, (_, index) => ({
        productId: `product-${String(index + 1).padStart(2, '0')}`,
        quantity: 1,
        unitPriceMinor: 1000,
      })),
    });
    elapsedSamples.push(performance.now() - started);
  }

  await db.exec('RESET ROLE');
  const sizeAfterOrdinaryInvoices = Number((await db.query(relationSizeSql)).rows[0].bytes);
  await db.exec('SET ROLE sayyer_app');
  const worstCaseElapsedSamples = [];
  for (let invoice = 0; invoice < worstCaseInvoices; invoice += 1) {
    const started = performance.now();
    await recordTenantInvoice(db, {
      tenantId: 'merchant-0001',
      type: 'sale',
      recordId: `bench-worst-${String(invoice).padStart(4, '0')}`,
      idempotencyKey: `bench-worst-idem-${String(invoice).padStart(4, '0')}`,
      occurredAt: '2026-11-29T12:00:00.000Z',
      createdBy: 'capacity-benchmark',
      items: Array.from({ length: worstCaseLines }, (_, index) => ({
        productId: `product-${String(index + 1).padStart(2, '0')}`,
        quantity: 1,
        unitPriceMinor: 1000,
      })),
    });
    const duration = performance.now() - started;
    elapsedSamples.push(duration);
    worstCaseElapsedSamples.push(duration);
  }

  await db.exec('RESET ROLE');
  const summary = await db.query(`SELECT
    (SELECT count(*)::int FROM tenant_state) AS merchants,
    (SELECT count(*)::int FROM sales) AS sales,
    (SELECT count(*)::int FROM sale_items) AS sale_lines,
    (SELECT count(*)::int FROM inventory_movements) AS movements,
    (SELECT count(*)::int FROM tenant_audit_events) AS audits,
    (SELECT sum(revision)::bigint FROM tenant_state) AS total_revisions`);
  const rows = summary.rows[0];
  const expectedInvoices = ordinaryInvoices + worstCaseInvoices;
  if (Number(rows.merchants) !== tenantCount || Number(rows.sales) !== expectedInvoices
    || Number(rows.sale_lines) !== ordinaryInvoices * linesPerOrdinaryInvoice + worstCaseInvoices * worstCaseLines
    || Number(rows.movements) !== Number(rows.sale_lines)
    || Number(rows.audits) !== expectedInvoices || Number(rows.total_revisions) !== expectedInvoices) {
    throw new Error(`Benchmark data integrity check failed: ${JSON.stringify(rows)}`);
  }

  const finalSize = Number((await db.query(relationSizeSql)).rows[0].bytes);
  const ordinaryStorageBytes = Math.max(0, sizeAfterOrdinaryInvoices - baselineSize);
  const worstCaseStorageBytes = Math.max(0, finalSize - sizeAfterOrdinaryInvoices);
  const sorted = elapsedSamples.slice().sort((a, b) => a - b);
  const worstSorted = worstCaseElapsedSamples.slice().sort((a, b) => a - b);
  const percentile = (values, fraction) => values[Math.min(values.length - 1, Math.floor(values.length * fraction))];
  const totalMs = elapsedSamples.reduce((sum, sample) => sum + sample, 0);
  const ordinaryTotalMs = elapsedSamples.slice(0, ordinaryInvoices).reduce((sum, sample) => sum + sample, 0);
  const worstTotalMs = worstCaseElapsedSamples.reduce((sum, sample) => sum + sample, 0);
  const report = {
    engine: 'PGlite (local PostgreSQL WASM; not a managed-host benchmark)',
    merchants: Number(rows.merchants),
    ordinaryInvoices: ordinaryInvoices,
    ordinaryLinesPerInvoice: linesPerOrdinaryInvoice,
    maxLineInvoices: worstCaseInvoices,
    maxLinesPerInvoice: worstCaseLines,
    totalInvoicesVerified: Number(rows.sales),
    totalLinesVerified: Number(rows.sale_lines),
    logicalRowMutations: (ordinaryInvoices * (3 * linesPerOrdinaryInvoice + 3)) + (worstCaseInvoices * (3 * worstCaseLines + 3)),
    sampleWritePathMs: Number(totalMs.toFixed(1)),
    sampleInvoicesPerSecond: Number((elapsedSamples.length / (totalMs / 1000)).toFixed(2)),
    ordinarySampleInvoicesPerSecond: Number((ordinaryInvoices / (ordinaryTotalMs / 1000)).toFixed(2)),
    worst40LineSampleInvoicesPerSecond: Number((worstCaseInvoices / (worstTotalMs / 1000)).toFixed(2)),
    ordinaryInvoiceLatencyMs: {
      p50: Number(percentile(elapsedSamples.slice(0, ordinaryInvoices).sort((a, b) => a - b), 0.50).toFixed(2)),
      p95: Number(percentile(elapsedSamples.slice(0, ordinaryInvoices).sort((a, b) => a - b), 0.95).toFixed(2)),
    },
    worst40LineInvoiceLatencyMs: {
      p50: Number(percentile(worstSorted, 0.50).toFixed(2)),
      p95: Number(percentile(worstSorted, 0.95).toFixed(2)),
      max: Number(worstSorted.at(-1).toFixed(2)),
    },
    ordinaryDataGrowthBytes: ordinaryStorageBytes,
    ordinaryBytesPerInvoiceIncludingIndexes: Number((ordinaryStorageBytes / ordinaryInvoices).toFixed(1)),
    ordinaryBytesPerLineIncludingIndexes: Number((ordinaryStorageBytes / (ordinaryInvoices * linesPerOrdinaryInvoice)).toFixed(1)),
    worst40LineDataGrowthBytes: worstCaseStorageBytes,
    worst40LineBytesPerInvoiceIncludingIndexes: Number((worstCaseStorageBytes / worstCaseInvoices).toFixed(1)),
    localTableAndIndexBytesBeforeInvoices: baselineSize,
    localTableAndIndexBytesAfterInvoices: finalSize,
    caveat: 'Single-process WASM test; useful for schema/write-amplification comparisons only. Not a Hyperdrive, managed-PostgreSQL, network, concurrency, or production capacity guarantee.',
  };
  console.log(JSON.stringify(report, null, 2));
} finally {
  await db.close();
}
