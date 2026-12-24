import { aggregateInvoiceBatchStockDeltas, MAX_DISTINCT_PRODUCTS_PER_BATCH, MAX_INVOICES_PER_BATCH, packTenantInvoiceBatch } from './invoice-batch.js';

const changes = result => Number(result?.meta?.changes ?? result?.changes ?? 0);
const isId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{8,128}$/u.test(value);
const isRequestId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/u.test(value);
async function requestHash(input) {
  const canonicalRequest = JSON.stringify({ batchId: input.batchId, requestId: input.requestId,
    baseRevision: input.baseRevision, invoices: input.invoices });
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalRequest)));
  return [...digest].map(value => value.toString(16).padStart(2, '0')).join('');
}

export class D1InvoiceBatchError extends Error {
  constructor(code, details = {}) { super(code); this.name = 'D1InvoiceBatchError'; this.code = code; this.details = details; }
}

function buildStockGuard(tenantId, deltas, activeOnly = true) {
  const entries = deltas instanceof Map ? [...deltas] : deltas;
  const productIdsJson = JSON.stringify(entries.map(([productId]) => productId));
  const deltasJson = JSON.stringify(entries.map(([productId, delta]) => ({ productId, delta })));
  return {
    sql: `AND (SELECT COUNT(*) FROM products WHERE tenant_id = ? AND ${activeOnly ? 'active = 1 AND ' : ''}
        product_id IN (SELECT value FROM json_each(?))) = ${entries.length}
      AND NOT EXISTS (SELECT 1 FROM json_each(?) d JOIN products p
        ON p.tenant_id = ? AND p.product_id = json_extract(d.value, '$.productId')
        WHERE p.stock_on_hand + CAST(json_extract(d.value, '$.delta') AS INTEGER) < 0)`,
    values: [tenantId, productIdsJson, deltasJson, tenantId],
  };
}

/** Persist one atomic batch: compact invoice payloads plus stock/audit ledgers. */
export async function recordD1InvoiceBatch(db, tenantId, actorId, input) {
  if (!db || !isId(tenantId) || !isId(input?.batchId) || !isRequestId(input?.requestId)
    || !Number.isSafeInteger(input?.baseRevision) || input.baseRevision < 0
    || !Array.isArray(input?.invoices) || input.invoices.length < 1 || input.invoices.length > MAX_INVOICES_PER_BATCH) {
    throw new D1InvoiceBatchError('invalid_invoice_batch');
  }
  const incomingIds = new Set(), incomingProductIds = new Set();
  for (const invoice of input.invoices) {
    if (!isId(invoice?.invoiceId) || incomingIds.has(invoice.invoiceId)) throw new D1InvoiceBatchError('invalid_invoice_batch_record');
    incomingIds.add(invoice.invoiceId);
    if (!Array.isArray(invoice.items) || invoice.items.length < 1 || invoice.items.length > 40
      || invoice.items.some(item => !isId(item?.productId))) throw new D1InvoiceBatchError('invalid_invoice_batch_line');
    for (const item of invoice.items) incomingProductIds.add(item.productId);
    if (incomingProductIds.size > MAX_DISTINCT_PRODUCTS_PER_BATCH) throw new D1InvoiceBatchError('invoice_batch_too_many_products');
  }
  const invoiceIds = [...incomingIds], productIds = [...incomingProductIds];
  const invoiceIdsJson = JSON.stringify(invoiceIds), productIdsJson = JSON.stringify(productIds);
  const fingerprint = await requestHash(input);
  const [duplicate, reusedBatchId] = await Promise.all([
    db.prepare(`SELECT batch_id, request_hash, base_revision FROM tenant_invoice_batches
      WHERE tenant_id = ? AND request_id = ?`).bind(tenantId, input.requestId).first(),
    db.prepare('SELECT request_id FROM tenant_invoice_batches WHERE tenant_id = ? AND batch_id = ?')
      .bind(tenantId, input.batchId).first(),
  ]);
  if (duplicate) {
    if (duplicate.batch_id !== input.batchId || duplicate.request_hash !== fingerprint) {
      throw new D1InvoiceBatchError('idempotency_key_reused');
    }
    return { duplicate: true, revision: Number(duplicate.base_revision) + 1, invoiceIds };
  }
  if (reusedBatchId) throw new D1InvoiceBatchError('batch_id_reused');

  const [state, oldIds, productsResult] = await Promise.all([
    db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?').bind(tenantId).first(),
    db.prepare(`SELECT 1 AS found WHERE EXISTS (
      SELECT 1 FROM sales WHERE tenant_id = ? AND sale_id IN (SELECT value FROM json_each(?))
      UNION ALL SELECT 1 FROM purchases WHERE tenant_id = ? AND purchase_id IN (SELECT value FROM json_each(?))
      UNION ALL SELECT 1 FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
        WHERE b.tenant_id = ? AND json_extract(i.value, '$.invoiceId') IN (SELECT value FROM json_each(?))
    )`).bind(tenantId, invoiceIdsJson, tenantId, invoiceIdsJson, tenantId, invoiceIdsJson).first(),
    db.prepare(`SELECT product_id, name, stock_on_hand, cost_price_minor FROM products
      WHERE tenant_id = ? AND active = 1 AND product_id IN (SELECT value FROM json_each(?))`)
      .bind(tenantId, productIdsJson).all(),
  ]);
  if (!state) throw new D1InvoiceBatchError('tenant_not_initialized');
  if (Number(state.revision) !== input.baseRevision) {
    throw new D1InvoiceBatchError('revision_conflict', { revision: Number(state.revision) });
  }
  if (oldIds) throw new D1InvoiceBatchError('invoice_id_conflict');

  const productMap = new Map((productsResult.results || []).map(product => [product.product_id, product]));
  const uniqueProductIds = incomingProductIds;
  if (productMap.size !== uniqueProductIds.size) throw new D1InvoiceBatchError('product_not_found');
  const enriched = input.invoices.map(invoice => ({
    ...invoice,
    createdBy: actorId,
    currency: 'DZD',
    items: Array.isArray(invoice.items) ? invoice.items.map(item => {
      const product = productMap.get(item?.productId);
      return { ...item, productNameSnapshot: product?.name || '',
        unitCostMinor: invoice.type === 'sale' ? (product?.cost_price_minor ?? null) : item?.unitPriceMinor };
    }) : invoice.items,
  }));
  const canonical = packTenantInvoiceBatch({ ...input, tenantId, invoices: enriched });
  const startingStock = new Map([...productMap].map(([id, product]) => [id, Number(product.stock_on_hand)]));
  let stock;
  try { stock = aggregateInvoiceBatchStockDeltas(canonical.payload.invoices, startingStock); }
  catch (error) { throw new D1InvoiceBatchError(error.message === 'stock_conflict' ? 'stock_conflict' : error.message); }
  const deltaMap = new Map(stock.deltas);
  const touchedProductIds = [...uniqueProductIds].sort();
  const stockDeltas = touchedProductIds.map(productId => [productId, deltaMap.get(productId) || 0]);
  const stockGuard = buildStockGuard(tenantId, stockDeltas);
  const nextCostByProduct = new Map();
  for (const invoice of canonical.payload.invoices) {
    if (invoice.type !== 'purchase') continue;
    for (const item of invoice.items) nextCostByProduct.set(item.productId, item.unitCostMinor);
  }
  const productsToWrite = touchedProductIds.filter(productId => {
    const stockDelta = deltaMap.get(productId) || 0;
    const nextCost = nextCostByProduct.get(productId);
    const currentCost = productMap.get(productId)?.cost_price_minor;
    const sameCost = currentCost == null ? nextCost == null : Number(currentCost) === nextCost;
    const changesCost = nextCost != null && !sameCost;
    return stockDelta !== 0 || changesCost;
  });
  const stockDeltasJson = JSON.stringify(productsToWrite.map(productId => ({
    productId, delta: deltaMap.get(productId) || 0,
  })));
  const productsToWriteJson = JSON.stringify(productsToWrite);
  const nextRevision = input.baseRevision + 1, writeToken = crypto.randomUUID();
  const statements = [db.prepare(`UPDATE tenant_state SET revision = ?, batch_write_token = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE tenant_id = ? AND revision = ? ${stockGuard.sql}`)
    .bind(nextRevision, writeToken, tenantId, input.baseRevision, ...stockGuard.values)];
  if (productsToWrite.length) {
    statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + COALESCE((
          SELECT CAST(json_extract(delta.value, '$.delta') AS INTEGER) FROM json_each(?) delta
          WHERE json_extract(delta.value, '$.productId') = products.product_id
        ), 0),
        cost_price_minor = COALESCE((SELECT CAST(json_extract(item.value, '$.unitCostMinor') AS INTEGER)
          FROM json_each(?, '$.invoices') inv, json_each(inv.value, '$.items') item
          WHERE json_extract(inv.value, '$.type') = 'purchase'
            AND json_extract(item.value, '$.productId') = products.product_id
          ORDER BY CAST(inv.key AS INTEGER) DESC LIMIT 1), cost_price_minor),
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ? AND product_id IN (SELECT value FROM json_each(?))
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ? AND batch_write_token = ?)`)
      .bind(stockDeltasJson, canonical.payloadJson, tenantId, productsToWriteJson, tenantId, writeToken));
  }
  statements.push(db.prepare(`INSERT INTO tenant_invoice_batches
      (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
    SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (
      SELECT 1 FROM tenant_state WHERE tenant_id = ? AND batch_write_token = ?)`)
    .bind(tenantId, input.batchId, input.requestId, fingerprint, input.baseRevision, canonical.invoiceCount,
      canonical.payloadJson, canonical.payloadBytes, tenantId, writeToken));
  const result = await db.batch(statements);
  if (changes(result[0]) !== 1) {
    const latest = await db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?').bind(tenantId).first();
    throw new D1InvoiceBatchError(Number(latest?.revision || 0) !== input.baseRevision
      ? 'revision_conflict' : 'stock_conflict', { revision: Number(latest?.revision || 0) });
  }
  return { duplicate: false, revision: nextRevision, invoiceIds };
}

export async function listD1CompactInvoices(db, tenantId, limit = 200) {
  const batches = await db.prepare(`SELECT json_extract(i.value, '$.invoiceId') AS invoice_id,
      json_extract(i.value, '$.type') AS type, i.value AS invoice_json, b.created_at, n.invoice_number,
      CASE WHEN v.invoice_id IS NULL THEN 0 ELSE 1 END AS is_voided
    FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
    LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id
      AND v.invoice_id = json_extract(i.value, '$.invoiceId')
    LEFT JOIN tenant_invoice_numbers n ON n.tenant_id = b.tenant_id
      AND n.invoice_id = json_extract(i.value, '$.invoiceId')
    WHERE b.tenant_id = ? ORDER BY b.created_at DESC, CAST(i.key AS INTEGER) DESC LIMIT ?`)
    .bind(tenantId, limit).all();
  return (batches.results || []).map(row => {
    const invoice = JSON.parse(row.invoice_json);
    const isSale = invoice.type === 'sale';
    const items = invoice.items.map(item => isSale
      ? { productId: item.productId, name: item.productNameSnapshot, quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor, unitCostMinor: item.unitCostMinor }
      : { productId: item.productId, name: item.productNameSnapshot, quantity: item.quantity,
        unitCostMinor: item.unitCostMinor });
    const total = items.reduce((sum, item) => sum + item.quantity * (isSale ? item.unitPriceMinor : item.unitCostMinor), 0);
    return { ...(isSale ? { sale_id: invoice.invoiceId, customer_type: invoice.customerType || 'retail' }
      : { purchase_id: invoice.invoiceId, supplier_name: invoice.supplierName }),
      status: row.is_voided ? 'voided' : (isSale ? 'completed' : 'received'), currency: invoice.currency || 'DZD',
      occurred_at: invoice.occurredAt, invoice_number: row.invoice_number || null, total_minor: total, items, _compact: true };
  });
}

export async function listD1CompactInventoryMovements(db, tenantId) {
  const rows = await db.prepare(`SELECT i.value AS invoice_json, v.actor_id AS return_actor_id, v.created_at AS returned_at
    FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
    LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id
      AND v.invoice_id = json_extract(i.value, '$.invoiceId')
    WHERE b.tenant_id = ?`).bind(tenantId).all();
  const movements = [];
  for (const row of rows.results || []) {
    const invoice = JSON.parse(row.invoice_json);
    for (const [index, item] of invoice.items.entries()) {
      const delta = invoice.type === 'sale' ? -item.quantity : item.quantity;
      movements.push({ tenant_id: tenantId, movement_id: `${invoice.invoiceId}:line:${index}`, product_id: item.productId,
        quantity_delta: delta, reason: invoice.type, source_id: invoice.invoiceId,
        actor_id: invoice.createdBy, occurred_at: invoice.occurredAt });
      if (row.returned_at) movements.push({ tenant_id: tenantId, movement_id: `${invoice.invoiceId}:return:${index}`, product_id: item.productId,
        quantity_delta: -delta, reason: 'return', source_id: invoice.invoiceId,
        actor_id: row.return_actor_id, occurred_at: row.returned_at });
    }
  }
  return movements;
}

export async function listD1InventoryLedger(db, tenantId) {
  const [legacy, compact] = await Promise.all([
    db.prepare(`SELECT tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at
      FROM inventory_movements WHERE tenant_id = ? ORDER BY occurred_at`).bind(tenantId).all(),
    listD1CompactInventoryMovements(db, tenantId),
  ]);
  return [...(legacy.results || []), ...compact].sort((a, b) => String(a.occurred_at).localeCompare(String(b.occurred_at)));
}

export async function summarizeD1CompactInvoices(db, tenantId) {
  const result = await db.prepare(`WITH invoices AS (
      SELECT json_extract(i.value, '$.invoiceId') AS invoice_id, json_extract(i.value, '$.type') AS type, i.value AS invoice_json
      FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i WHERE b.tenant_id = ?
    ), live AS (
      SELECT * FROM invoices WHERE NOT EXISTS (SELECT 1 FROM tenant_invoice_voids v
        WHERE v.tenant_id = ? AND v.invoice_id = invoices.invoice_id)
    )
    SELECT
      SUM(CASE WHEN type = 'sale' THEN 1 ELSE 0 END) AS completed_sales,
      SUM(CASE WHEN type = 'purchase' THEN 1 ELSE 0 END) AS completed_purchases,
      SUM(CASE WHEN type = 'sale' THEN (SELECT COALESCE(SUM(CAST(json_extract(item.value, '$.quantity') AS INTEGER) * CAST(json_extract(item.value, '$.unitPriceMinor') AS INTEGER)), 0)
        FROM json_each(live.invoice_json, '$.items') item) ELSE 0 END) AS sales_total_minor,
      SUM(CASE WHEN type = 'purchase' THEN (SELECT COALESCE(SUM(CAST(json_extract(item.value, '$.quantity') AS INTEGER) * CAST(json_extract(item.value, '$.unitCostMinor') AS INTEGER)), 0)
        FROM json_each(live.invoice_json, '$.items') item) ELSE 0 END) AS purchase_total_minor
    FROM live`).bind(tenantId, tenantId).first();
  return Object.fromEntries(Object.entries(result || {}).map(([key, value]) => [key, Number(value || 0)]));
}

export async function trendD1CompactInvoices(db, tenantId, period) {
  const key = period.key.replaceAll('s.occurred_at', 'occurred_at');
  const result = await db.prepare(`WITH invoices AS (
      SELECT json_extract(i.value, '$.invoiceId') AS invoice_id, json_extract(i.value, '$.type') AS type,
        json_extract(i.value, '$.occurredAt') AS occurred_at, i.value AS invoice_json
      FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i WHERE b.tenant_id = ?
    )
    SELECT ${key} AS period_key,
      SUM((SELECT COALESCE(SUM(CAST(json_extract(item.value, '$.quantity') AS INTEGER) * CAST(json_extract(item.value, '$.unitPriceMinor') AS INTEGER)), 0)
        FROM json_each(invoices.invoice_json, '$.items') item)) AS total_minor,
      SUM((SELECT COALESCE(SUM(CASE WHEN json_extract(item.value, '$.unitCostMinor') IS NULL THEN 0
        ELSE CAST(json_extract(item.value, '$.quantity') AS INTEGER) * (CAST(json_extract(item.value, '$.unitPriceMinor') AS INTEGER) - CAST(json_extract(item.value, '$.unitCostMinor') AS INTEGER)) END), 0)
        FROM json_each(invoices.invoice_json, '$.items') item)) AS profit_minor,
      SUM((SELECT COUNT(*) FROM json_each(invoices.invoice_json, '$.items') item
        WHERE json_extract(item.value, '$.unitCostMinor') IS NULL)) AS missing_cost_count,
      COUNT(*) AS sales_count
    FROM invoices WHERE type = 'sale' AND NOT EXISTS (SELECT 1 FROM tenant_invoice_voids v
      WHERE v.tenant_id = ? AND v.invoice_id = invoices.invoice_id)
      AND datetime(occurred_at, '+1 hour') >= datetime(${period.start})
      AND datetime(occurred_at, '+1 hour') < datetime(${period.end})
    GROUP BY period_key ORDER BY period_key`).bind(tenantId, tenantId).all();
  return result.results || [];
}

export async function voidD1CompactInvoice(db, tenantId, actorId, auditId, requestId, type, invoiceId, options = {}) {
  const invoice = await db.prepare(`SELECT i.value AS invoice_json, CASE WHEN v.invoice_id IS NULL THEN 0 ELSE 1 END AS is_voided
    FROM tenant_invoice_batches b, json_each(b.payload_json, '$.invoices') i
    LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id AND v.invoice_id = json_extract(i.value, '$.invoiceId')
    WHERE b.tenant_id = ? AND json_extract(i.value, '$.invoiceId') = ? AND json_extract(i.value, '$.type') = ? LIMIT 1`)
    .bind(tenantId, invoiceId, type).first();
  if (!invoice || invoice.is_voided) throw new D1InvoiceBatchError('record_not_found_or_already_voided');
  const data = JSON.parse(invoice.invoice_json);
  const deltas = new Map();
  for (const item of data.items) {
    const delta = type === 'sale' ? item.quantity : -item.quantity;
    deltas.set(item.productId, (deltas.get(item.productId) || 0) + delta);
  }
  const products = await db.prepare(`SELECT product_id, stock_on_hand FROM products
    WHERE tenant_id = ? AND product_id IN (${[...deltas.keys()].map(() => '?').join(',')}) ORDER BY product_id`)
    .bind(tenantId, ...deltas.keys()).all();
  const current = new Map((products.results || []).map(row => [row.product_id, Number(row.stock_on_hand)]));
  if (current.size !== deltas.size) throw new D1InvoiceBatchError('product_not_found');
  if ([...deltas].some(([id, delta]) => current.get(id) + delta < 0)) throw new D1InvoiceBatchError('stock_conflict');
  const state = await db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?').bind(tenantId).first();
  if (!state) throw new D1InvoiceBatchError('tenant_not_initialized');
  const baseRevision = options.expectedRevision == null ? Number(state.revision) : options.expectedRevision;
  const nextRevision = baseRevision + 1;
  const guard = buildStockGuard(tenantId, [...deltas], false), writeToken = crypto.randomUUID();
  const statements = [db.prepare(`UPDATE tenant_state SET revision = ?, batch_write_token = ?,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE tenant_id = ? AND revision = ? ${guard.sql}`).bind(nextRevision, writeToken, tenantId, baseRevision, ...guard.values)];
  for (const [productId, delta] of deltas) {
    statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ? AND product_id = ? AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ? AND batch_write_token = ?)`)
      .bind(delta, tenantId, productId, tenantId, writeToken));
  }
  statements.push(db.prepare(`INSERT INTO tenant_invoice_voids (tenant_id, invoice_id, invoice_type, request_id, actor_id, base_revision)
    SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ? AND batch_write_token = ?)`)
    .bind(tenantId, invoiceId, type, requestId, actorId, baseRevision, tenantId, writeToken));
  if (options.actionReceipt) {
    statements.push(db.prepare(`INSERT INTO merchant_action_receipts
      (tenant_id, action_id, payload_hash, response_json)
      SELECT ?1, ?2, ?3, ?4 WHERE EXISTS (SELECT 1 FROM tenant_invoice_voids
        WHERE tenant_id = ?1 AND invoice_id = ?5 AND request_id = ?2)`)
      .bind(tenantId, requestId, options.actionReceipt.payloadHash, JSON.stringify(options.actionReceipt.response), invoiceId));
  }
  const result = await db.batch(statements);
  if (changes(result[0]) !== 1) throw new D1InvoiceBatchError('revision_conflict');
  return { revision: nextRevision };
}
