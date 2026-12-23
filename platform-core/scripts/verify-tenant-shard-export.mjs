#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { resolve } from 'node:path';

export function verifyTenantShardBackup(sqlite, sql) {
  sqlite.exec(sql);
  const integrity = sqlite.prepare('PRAGMA integrity_check').get();
  if (integrity?.integrity_check !== 'ok') throw new Error('SQLite integrity_check did not return ok');
  const tables = new Set(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
  for (const name of ['tenant_state', 'products', 'sales', 'sale_items', 'purchases', 'purchase_items', 'inventory_movements']) {
    if (!tables.has(name)) throw new Error(`Backup is missing required table: ${name}`);
  }
  const foreignKeys = sqlite.prepare('PRAGMA foreign_key_check').all();
  if (foreignKeys.length) throw new Error('Backup contains foreign-key violations');

  let compactBatches = 0, compactInvoices = 0, compactReturns = 0;
  if (tables.has('tenant_invoice_batches')) {
    const problems = sqlite.prepare(`SELECT COUNT(*) AS count FROM tenant_invoice_batches b
      LEFT JOIN tenant_state t ON t.tenant_id = b.tenant_id
      WHERE t.tenant_id IS NULL OR b.payload_bytes != length(CAST(b.payload_json AS BLOB))
        OR b.payload_bytes > 1000000
        OR json_array_length(json_extract(b.payload_json, '$.invoices')) != b.invoice_count
        OR json_extract(b.payload_json, '$.tenantId') != b.tenant_id
        OR json_extract(b.payload_json, '$.batchId') != b.batch_id
        OR json_extract(b.payload_json, '$.requestId') != b.request_id`).get();
    if (Number(problems.count)) throw new Error('Backup compact invoice batches are inconsistent');
    const duplicateIds = sqlite.prepare(`SELECT COUNT(*) AS count FROM (
      SELECT tenant_id, json_extract(i.value, '$.invoiceId') AS invoice_id
      FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
      GROUP BY tenant_id, invoice_id HAVING COUNT(*) > 1
      UNION ALL
      SELECT b.tenant_id, json_extract(i.value, '$.invoiceId') AS invoice_id
      FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
      JOIN sales s ON s.tenant_id = b.tenant_id AND s.sale_id = json_extract(i.value, '$.invoiceId')
      UNION ALL
      SELECT b.tenant_id, json_extract(i.value, '$.invoiceId') AS invoice_id
      FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
      JOIN purchases p ON p.tenant_id = b.tenant_id AND p.purchase_id = json_extract(i.value, '$.invoiceId')
    )`).get();
    if (Number(duplicateIds.count)) throw new Error('Backup contains duplicate compact/legacy invoice IDs');
    const compact = sqlite.prepare(`SELECT COUNT(*) AS batches,
        COALESCE(SUM(invoice_count), 0) AS invoices FROM tenant_invoice_batches`).get();
    compactBatches = Number(compact.batches);
    compactInvoices = Number(compact.invoices);
  }
  if (tables.has('tenant_invoice_voids')) {
    const problems = sqlite.prepare(`SELECT COUNT(*) AS count FROM tenant_invoice_voids v
      LEFT JOIN tenant_state t ON t.tenant_id = v.tenant_id
      WHERE t.tenant_id IS NULL OR NOT (
        (v.invoice_type = 'sale' AND EXISTS (SELECT 1 FROM sales s WHERE s.tenant_id = v.tenant_id AND s.sale_id = v.invoice_id))
        OR (v.invoice_type = 'purchase' AND EXISTS (SELECT 1 FROM purchases p WHERE p.tenant_id = v.tenant_id AND p.purchase_id = v.invoice_id))
        OR EXISTS (SELECT 1 FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
          WHERE b.tenant_id = v.tenant_id AND json_extract(i.value, '$.invoiceId') = v.invoice_id
            AND json_extract(i.value, '$.type') = v.invoice_type)
      )`).get();
    if (Number(problems.count)) throw new Error('Backup compact invoice return references are inconsistent');
    compactReturns = Number(sqlite.prepare('SELECT COUNT(*) AS count FROM tenant_invoice_voids').get().count);
  }
  if (tables.has('tenant_batch_write_guards')) {
    const problems = sqlite.prepare(`SELECT COUNT(*) AS count FROM tenant_batch_write_guards g
      LEFT JOIN tenant_state t ON t.tenant_id = g.tenant_id WHERE t.tenant_id IS NULL`).get();
    if (Number(problems.count)) throw new Error('Backup compact batch guard references are inconsistent');
  }
  return { tenants: Number(sqlite.prepare('SELECT COUNT(*) AS count FROM tenant_state').get().count),
    legacySales: Number(sqlite.prepare('SELECT COUNT(*) AS count FROM sales').get().count),
    legacyPurchases: Number(sqlite.prepare('SELECT COUNT(*) AS count FROM purchases').get().count),
    compactBatches, compactInvoices, compactReturns };
}

async function main() {
  const input = process.argv[2];
  if (!input || input.startsWith('-')) throw new Error('Usage: node scripts/verify-tenant-shard-export.mjs <wrangler-export.sql>');
  const sql = await readFile(resolve(input), 'utf8');
  const sqlite = new DatabaseSync(':memory:');
  try {
    const summary = verifyTenantShardBackup(sqlite, sql);
    console.log(`Tenant-shard backup verified: ${summary.tenants} tenant(s), ${summary.legacySales} legacy sale(s), ${summary.legacyPurchases} legacy purchase(s), ${summary.compactBatches} compact batch(es), ${summary.compactInvoices} compact invoice(s), ${summary.compactReturns} compact return(s).`);
    console.log('The SQL export was loaded only into an in-memory SQLite database; business identifiers and amounts were not printed.');
  } finally { sqlite.close(); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(`Tenant-shard backup verification failed: ${error.message}`); process.exitCode = 1; });
}
