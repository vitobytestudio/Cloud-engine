import { aggregateInvoiceBatchStockDeltas, MAX_DISTINCT_PRODUCTS_PER_BATCH, MAX_INVOICES_PER_BATCH, packTenantInvoiceBatch } from '../invoice-batch.js';
import { tenantTransaction, TenantDataError } from './tenant-repository.js';
import { recordPostgresTenantContext } from './diagnostics.js';

const idPattern = /^[A-Za-z0-9_-]{8,128}$/u;
const requestPattern = /^[A-Za-z0-9_-]{16,128}$/u;

export class PostgresInvoiceBatchError extends Error {
  constructor(code, details = {}) { super(code); this.name = 'PostgresInvoiceBatchError'; this.code = code; this.details = details; }
}

async function requestHash(input) {
  const canonical = JSON.stringify({ batchId: input.batchId, requestId: input.requestId,
    baseRevision: input.baseRevision, invoices: input.invoices });
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical)));
  return [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
}

function validateInput(input) {
  if (!input || !idPattern.test(input.batchId || '') || !requestPattern.test(input.requestId || '')
    || !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0
    || !Array.isArray(input.invoices) || input.invoices.length < 1 || input.invoices.length > MAX_INVOICES_PER_BATCH) {
    throw new PostgresInvoiceBatchError('invalid_invoice_batch');
  }
  const invoiceIds = new Set(), productIds = new Set();
  for (const invoice of input.invoices) {
    if (!idPattern.test(invoice?.invoiceId || '') || invoiceIds.has(invoice.invoiceId)) {
      throw new PostgresInvoiceBatchError('invalid_invoice_batch_record');
    }
    invoiceIds.add(invoice.invoiceId);
    if (!Array.isArray(invoice.items) || invoice.items.length < 1 || invoice.items.length > 40
      || invoice.items.some(item => !idPattern.test(item?.productId || ''))) {
      throw new PostgresInvoiceBatchError('invalid_invoice_batch_line');
    }
    for (const item of invoice.items) productIds.add(item.productId);
    if (productIds.size > MAX_DISTINCT_PRODUCTS_PER_BATCH) {
      throw new PostgresInvoiceBatchError('invoice_batch_too_many_products');
    }
  }
  return { invoiceIds: [...invoiceIds], productIds: [...productIds] };
}

function mapPackError(error) {
  if (error instanceof TypeError) throw new PostgresInvoiceBatchError(error.message || 'invalid_invoice_batch');
  throw error;
}

export async function recordPostgresInvoiceBatch(client, tenantId, actorId, input) {
  const { invoiceIds, productIds } = validateInput(input);
  const fingerprint = await requestHash(input);
  return tenantTransaction(client, tenantId, async tx => {
    const stateResult = await tx.query('SELECT revision FROM tenant_state WHERE tenant_id = $1 FOR UPDATE', [tenantId]);
    if (!stateResult.rows[0]) throw new PostgresInvoiceBatchError('tenant_not_initialized');
    const currentRevision = Number(stateResult.rows[0].revision);

    const prior = await tx.query(`SELECT batch_id, request_hash, base_revision, resulting_revision
      FROM tenant_invoice_batches WHERE tenant_id = $1 AND request_id = $2`, [tenantId, input.requestId]);
    if (prior.rows[0]) {
      const row = prior.rows[0];
      if (row.batch_id !== input.batchId || row.request_hash !== fingerprint) {
        throw new PostgresInvoiceBatchError('idempotency_key_reused');
      }
      return { duplicate: true, revision: Number(row.resulting_revision), invoiceIds };
    }
    const reused = await tx.query('SELECT 1 FROM tenant_invoice_batches WHERE tenant_id = $1 AND batch_id = $2', [tenantId, input.batchId]);
    if (reused.rows.length) throw new PostgresInvoiceBatchError('batch_id_reused');
    if (currentRevision !== input.baseRevision) {
      throw new PostgresInvoiceBatchError('revision_conflict', { revision: currentRevision });
    }

    const oldIds = await tx.query(`SELECT EXISTS (
        SELECT 1 FROM sales WHERE tenant_id = $1 AND sale_id = ANY($2::text[])
        UNION ALL SELECT 1 FROM purchases WHERE tenant_id = $1 AND purchase_id = ANY($2::text[])
        UNION ALL SELECT 1 FROM tenant_invoice_batches b
          CROSS JOIN LATERAL jsonb_array_elements(b.payload_json->'invoices') i
          WHERE b.tenant_id = $1 AND i->>'invoiceId' = ANY($2::text[])
      ) AS found`, [tenantId, invoiceIds]);
    if (oldIds.rows[0]?.found) throw new PostgresInvoiceBatchError('invoice_id_conflict');

    const productsResult = await tx.query(`SELECT product_id, name, stock_on_hand, cost_price_minor
      FROM products WHERE tenant_id = $1 AND active = TRUE AND product_id = ANY($2::text[])
      ORDER BY product_id FOR UPDATE`, [tenantId, productIds]);
    const products = new Map(productsResult.rows.map(product => [product.product_id, product]));
    if (products.size !== productIds.length) throw new PostgresInvoiceBatchError('product_not_found');

    const enriched = input.invoices.map(invoice => ({
      ...invoice, createdBy: actorId, currency: 'DZD',
      items: invoice.items.map(item => {
        const product = products.get(item.productId);
        return { ...item, productNameSnapshot: product.name,
          unitCostMinor: invoice.type === 'sale' ? (product.cost_price_minor == null ? null : Number(product.cost_price_minor)) : item.unitPriceMinor };
      }),
    }));
    let canonical;
    try { canonical = packTenantInvoiceBatch({ ...input, tenantId, invoices: enriched }); }
    catch (error) { mapPackError(error); }
    const startingStock = new Map([...products].map(([id, product]) => [id, Number(product.stock_on_hand)]));
    let stock;
    try { stock = aggregateInvoiceBatchStockDeltas(canonical.payload.invoices, startingStock); }
    catch (error) { throw new PostgresInvoiceBatchError(error.message === 'stock_conflict' ? 'stock_conflict' : error.message); }

    const netDeltas = new Map(stock.deltas);
    const touchedIds = [...new Set(canonical.payload.invoices.flatMap(invoice => invoice.items.map(item => item.productId)))].sort();
    const stockRows = touchedIds.map(productId => {
      let lastPurchaseCost = null;
      for (const invoice of canonical.payload.invoices) {
        if (invoice.type !== 'purchase') continue;
        for (const item of invoice.items) if (item.productId === productId) lastPurchaseCost = item.unitCostMinor;
      }
      return [productId, netDeltas.get(productId) || 0, lastPurchaseCost];
    });
    const ids = stockRows.map(row => row[0]), deltas = stockRows.map(row => row[1]), costs = stockRows.map(row => row[2]);
    const updated = await tx.query(`UPDATE products AS p SET
        stock_on_hand = p.stock_on_hand + d.delta,
        cost_price_minor = COALESCE(d.cost, p.cost_price_minor), updated_at = now()
      FROM unnest($2::text[], $3::bigint[], $4::bigint[]) AS d(product_id, delta, cost)
      WHERE p.tenant_id = $1 AND p.product_id = d.product_id
      RETURNING p.product_id`, [tenantId, ids, deltas, costs]);
    if (updated.rowCount !== touchedIds.length) throw new PostgresInvoiceBatchError('stock_conflict');

    const nextRevision = input.baseRevision + 1;
    await tx.query('UPDATE tenant_state SET revision = $1, updated_at = now() WHERE tenant_id = $2 AND revision = $3',
      [nextRevision, tenantId, input.baseRevision]);
    const insertedBatch = await tx.query(`INSERT INTO tenant_invoice_batches
        (tenant_id, batch_id, request_id, request_hash, base_revision, resulting_revision, invoice_count, payload_json, payload_bytes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9) RETURNING tenant_id, payload_json`,
    [tenantId, input.batchId, input.requestId, fingerprint, input.baseRevision, nextRevision,
      canonical.invoiceCount, canonical.payloadJson, canonical.payloadBytes]);
    await tx.query(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      VALUES ($1,$2,$3,'invoice_batch.committed',$4)`, [tenantId, `batch-${input.batchId}`, actorId || null, input.requestId]);
    let insertObserved = null;
    if (input.trace) {
      const returnedPayloadValue = insertedBatch.rows?.[0]?.payload_json;
      let returnedPayload = returnedPayloadValue;
      if (typeof returnedPayloadValue === 'string') {
        try { returnedPayload = JSON.parse(returnedPayloadValue); } catch { returnedPayload = null; }
      }
      const returnedInvoice = returnedPayload?.invoices?.find(invoice => invoice.invoiceId === input.invoices[0].invoiceId);
      insertObserved = { insert_row_count: insertedBatch.rowCount, returned_tenant_id: insertedBatch.rows?.[0]?.tenant_id,
        returned_invoice_id: returnedInvoice?.invoiceId || null, returned_invoice_type: returnedInvoice?.type || null,
        canonical_invoice_count: canonical.invoiceCount,
        first_invoice_id_match: canonical.payload.invoices.some(invoice => invoice.invoiceId === input.invoices[0].invoiceId),
        first_invoice_type_match: canonical.payload.invoices.some(invoice => invoice.type === input.invoices[0].type) };
    }
    await recordPostgresTenantContext(tx, input.trace, {
      stage: 'compact-batch-context-after-insert', tenantId, recordId: input.invoices[0].invoiceId,
      recordType: input.invoices[0].type, table: 'public.tenant_invoice_batches',
      route: input.route || 'invoice-batch-write', origin: input.origin, originHeader: input.originHeader,
      observed: insertObserved,
    });
    return { duplicate: false, revision: nextRevision, invoiceIds };
  });
}

export async function listPostgresCompactInvoices(client, tenantId) {
  return tenantTransaction(client, tenantId, async tx => {
    const result = await tx.query(`SELECT b.batch_id, b.created_at, b.payload_json,
        COALESCE(jsonb_agg(v.invoice_id) FILTER (WHERE v.invoice_id IS NOT NULL), '[]'::jsonb) AS voided_ids
      FROM tenant_invoice_batches b LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id
      WHERE b.tenant_id = $1 GROUP BY b.tenant_id, b.batch_id ORDER BY b.created_at DESC`, [tenantId]);
    const invoices = [];
    for (const row of result.rows || []) {
      const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
      const voided = new Set(Array.isArray(row.voided_ids) ? row.voided_ids : []);
      for (const [index, invoice] of (payload?.invoices || []).entries()) {
        const isSale = invoice.type === 'sale';
        const items = (invoice.items || []).map(item => isSale
          ? { productId: item.productId, name: item.productNameSnapshot, quantity: Number(item.quantity),
            unitPriceMinor: Number(item.unitPriceMinor), unitCostMinor: item.unitCostMinor == null ? null : Number(item.unitCostMinor) }
          : { productId: item.productId, name: item.productNameSnapshot, quantity: Number(item.quantity), unitCostMinor: Number(item.unitCostMinor) });
        const total = items.reduce((sum, item) => sum + item.quantity * (isSale ? item.unitPriceMinor : item.unitCostMinor), 0);
        invoices.push({ ...(isSale ? { sale_id: invoice.invoiceId, customer_type: invoice.customerType || 'retail' }
          : { purchase_id: invoice.invoiceId, supplier_name: invoice.supplierName }),
          status: voided.has(invoice.invoiceId) ? 'voided' : (isSale ? 'completed' : 'received'),
          currency: invoice.currency || 'DZD', occurred_at: invoice.occurredAt, total_minor: total, items,
          _compact: true, _batch_id: row.batch_id, _batch_index: index });
      }
    }
    return invoices;
  });
}

export async function voidPostgresCompactInvoice(client, tenantId, data) {
  return tenantTransaction(client, tenantId, async tx => {
    await data.trace?.('before-prior-request');
    const priorRequest = await tx.query('SELECT invoice_id FROM tenant_invoice_voids WHERE tenant_id = $1 AND request_id = $2',
      [tenantId, data.requestId]);
    await data.trace?.(`after-prior-request-${priorRequest.rows[0] ? 'found' : 'empty'}`);
    if (priorRequest.rows[0]?.invoice_id === data.recordId) {
      const state = await tx.query('SELECT revision FROM tenant_state WHERE tenant_id = $1', [tenantId]);
      return { duplicate: true, revision: Number(state.rows[0]?.revision || 0) };
    }
    const state = await tx.query('SELECT revision FROM tenant_state WHERE tenant_id = $1 FOR UPDATE', [tenantId]);
    if (!state.rows[0]) throw new TenantDataError('tenant_not_initialized');
    const currentRevision = Number(state.rows[0].revision);
    await data.trace?.(`tenant-state-ready-revision-${currentRevision}`);
    await recordPostgresTenantContext(tx, data.trace, {
      stage: 'compact-return-context-before-lookup', tenantId, recordId: data.recordId,
      recordType: data.type, table: 'public.tenant_invoice_batches', route: data.route, origin: data.origin,
      originHeader: data.originHeader,
    });
    await data.trace?.('before-batch-invoice-lookup');
    const batchResult = await tx.query(`SELECT b.payload_json, b.batch_id, i.value AS invoice_json
      FROM tenant_invoice_batches b CROSS JOIN LATERAL jsonb_array_elements(b.payload_json->'invoices') i(value)
      WHERE b.tenant_id = $1 AND i.value->>'invoiceId' = $2 AND i.value->>'type' = $3`,
    [tenantId, data.recordId, data.type]);
    await data.trace?.(`after-batch-invoice-lookup-${batchResult.rows[0] ? 'found' : 'empty'}`);
    if (!batchResult.rows[0]) throw new TenantDataError('record_not_found_or_already_voided');
    const priorVoid = await tx.query('SELECT invoice_id FROM tenant_invoice_voids WHERE tenant_id = $1 AND invoice_id = $2',
      [tenantId, data.recordId]);
    if (priorVoid.rows.length) throw new TenantDataError('record_not_found_or_already_voided');
    const invoice = typeof batchResult.rows[0].invoice_json === 'string'
      ? JSON.parse(batchResult.rows[0].invoice_json) : batchResult.rows[0].invoice_json;
    const productDeltas = new Map();
    for (const item of invoice.items || []) {
      const delta = data.type === 'sale' ? Number(item.quantity) : -Number(item.quantity);
      productDeltas.set(item.productId, (productDeltas.get(item.productId) || 0) + delta);
    }
    const ids = [...productDeltas.keys()].sort();
    const products = await tx.query(`SELECT product_id, stock_on_hand FROM products
      WHERE tenant_id = $1 AND product_id = ANY($2::text[]) ORDER BY product_id FOR UPDATE`, [tenantId, ids]);
    const stock = new Map(products.rows.map(row => [row.product_id, Number(row.stock_on_hand)]));
    if (stock.size !== ids.length) throw new TenantDataError('product_not_found');
    if ([...productDeltas].some(([id, delta]) => stock.get(id) + delta < 0)) throw new TenantDataError('stock_conflict');
    const deltas = ids.map(id => productDeltas.get(id));
    const result = await tx.query(`UPDATE products p SET stock_on_hand = p.stock_on_hand + d.delta, updated_at = now()
      FROM unnest($2::text[], $3::bigint[]) AS d(product_id, delta)
      WHERE p.tenant_id = $1 AND p.product_id = d.product_id RETURNING p.product_id`, [tenantId, ids, deltas]);
    if (result.rowCount !== ids.length) throw new TenantDataError('stock_conflict');
    const nextRevision = currentRevision + 1;
    await tx.query('UPDATE tenant_state SET revision = $1, updated_at = now() WHERE tenant_id = $2', [nextRevision, tenantId]);
    await tx.query(`INSERT INTO tenant_invoice_voids (tenant_id, invoice_id, invoice_type, request_id, actor_id, base_revision)
      VALUES ($1,$2,$3,$4,$5,$6)`, [tenantId, data.recordId, data.type, data.requestId, data.actorId || '', currentRevision]);
    await tx.query(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      VALUES ($1,$2,$3,$4,$5)`, [tenantId, data.auditId, data.actorId || null,
      data.type === 'sale' ? 'sale.voided' : 'purchase.voided', data.requestId]);
    return { duplicate: false, revision: nextRevision };
  });
}
