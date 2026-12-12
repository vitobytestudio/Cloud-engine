import { DatabaseSync } from 'node:sqlite';
import { readFile, stat, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = await readFile(path.join(root, 'database/tenant-shard-migrations/0001_initial.sql'), 'utf8');
const dbPath = path.join(tmpdir(), `sayyer-d1-storage-local-${process.pid}.sqlite`);
const merchants = 300;
const ordinaryInvoices = 3_000;
const ordinaryLines = 3;
const largeInvoices = 50;
const largeLines = 40;

const db = new DatabaseSync(dbPath);
const fileSize = async () => (await stat(dbPath)).size;
const tenantId = number => `merchant-${String(number).padStart(4, '0')}`;
const productId = number => `product-${String(number).padStart(2, '0')}`;

try {
  db.exec('PRAGMA journal_mode=DELETE; PRAGMA foreign_keys=ON;');
  db.exec(schema);

  const insertTenant = db.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)');
  const insertProduct = db.prepare(`INSERT INTO products
    (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
    VALUES (?, ?, ?, 1000, 500, 1000000)`);
  for (let merchant = 1; merchant <= merchants; merchant += 1) {
    const tenant = tenantId(merchant);
    insertTenant.run(tenant);
    for (let product = 1; product <= largeLines; product += 1) {
      insertProduct.run(tenant, productId(product), `Synthetic product ${product}`);
    }
  }

  const baselineBytes = await fileSize();
  const insertSale = db.prepare(`INSERT INTO sales
    (tenant_id, sale_id, occurred_at, created_by, idempotency_key)
    VALUES (?, ?, ?, ?, ?)`);
  const insertLine = db.prepare(`INSERT INTO sale_items
    (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor)
    VALUES (?, ?, ?, ?, ?, 1, 1000)`);
  const updateStock = db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand - 1
    WHERE tenant_id = ? AND product_id = ? AND stock_on_hand > 0`);
  const insertMovement = db.prepare(`INSERT INTO inventory_movements
    (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
    VALUES (?, ?, ?, -1, 'sale', ?, 'capacity-benchmark', ?)`);
  const updateRevision = db.prepare(`UPDATE tenant_state SET revision = revision + 1 WHERE tenant_id = ?`);
  const insertAudit = db.prepare(`INSERT INTO tenant_audit_events
    (tenant_id, event_id, actor_id, action, request_id)
    VALUES (?, ?, 'capacity-benchmark', 'sale.created', ?)`);

  function recordInvoice(tenant, saleId, lines) {
    db.exec('BEGIN');
    try {
      const occurredAt = '2026-11-29T00:00:00.000Z';
      const idempotencyKey = `bench-idempotency-${saleId}`;
      insertSale.run(tenant, saleId, occurredAt, 'capacity-benchmark', idempotencyKey);
      for (let line = 1; line <= lines; line += 1) {
        const product = productId(line);
        insertLine.run(tenant, saleId, line - 1, product, `Synthetic product ${line}`);
        updateStock.run(tenant, product);
        insertMovement.run(tenant, randomUUID(), product, saleId, occurredAt);
      }
      updateRevision.run(tenant);
      insertAudit.run(tenant, `${saleId}-audit`, idempotencyKey);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  for (let index = 0; index < ordinaryInvoices; index += 1) {
    const merchant = (index % merchants) + 1;
    recordInvoice(tenantId(merchant), `ordinary-${String(index).padStart(5, '0')}`, ordinaryLines);
  }
  const afterOrdinaryBytes = await fileSize();

  for (let index = 0; index < largeInvoices; index += 1) {
    recordInvoice(tenantId(1), `large-${String(index).padStart(4, '0')}`, largeLines);
  }
  const afterAllBytes = await fileSize();

  const counts = db.prepare(`SELECT
    (SELECT count(*) FROM tenant_state) AS merchants,
    (SELECT count(*) FROM sales) AS invoices,
    (SELECT count(*) FROM sale_items) AS lines,
    (SELECT count(*) FROM inventory_movements) AS movements,
    (SELECT sum(revision) FROM tenant_state) AS revisions`).get();
  if (Number(counts.merchants) !== merchants
    || Number(counts.invoices) !== ordinaryInvoices + largeInvoices
    || Number(counts.lines) !== ordinaryInvoices * ordinaryLines + largeInvoices * largeLines
    || Number(counts.movements) !== Number(counts.lines)
    || Number(counts.revisions) !== Number(counts.invoices)) {
    throw new Error(`Local D1-storage sample integrity check failed: ${JSON.stringify(counts)}`);
  }

  const ordinaryGrowth = afterOrdinaryBytes - baselineBytes;
  const largeGrowth = afterAllBytes - afterOrdinaryBytes;
  console.log(JSON.stringify({
    engine: 'Local SQLite with D1 shard schema; not a remote Cloudflare D1 measurement',
    merchants,
    ordinaryInvoices,
    ordinaryLinesPerInvoice: ordinaryLines,
    largeInvoices,
    largeLinesPerInvoice: largeLines,
    verified: counts,
    ordinaryGrowthBytes: ordinaryGrowth,
    ordinaryBytesPerInvoice: Number((ordinaryGrowth / ordinaryInvoices).toFixed(1)),
    largeGrowthBytes: largeGrowth,
    largeBytesPerInvoice: Number((largeGrowth / largeInvoices).toFixed(1)),
    combinedGrowthBytes: afterAllBytes - baselineBytes,
    caveat: 'Synthetic local SQLite file-size estimate only; actual D1 allocation, page accounting, and remaining production capacity must be read from Cloudflare. No Cloudflare database is accessed or changed.',
  }, null, 2));
} finally {
  db.close();
  await rm(dbPath, { force: true });
}
