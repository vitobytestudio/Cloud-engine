import { voidD1CompactInvoice, D1InvoiceBatchError } from './invoice-batch-d1.js';

export class MerchantActionError extends Error {
  constructor(code, status = 409) { super(code); this.name = 'MerchantActionError'; this.code = code; this.status = status; }
}
const changes = result => Number(result?.meta?.changes ?? result?.changes ?? 0);
const sha256 = async value => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))]
  .map(byte => byte.toString(16).padStart(2, '0')).join('');

async function findReceipt(db, tenantId, actionId) {
  return db.prepare(`SELECT payload_hash, response_json FROM merchant_action_receipts
    WHERE tenant_id = ?1 AND action_id = ?2`).bind(tenantId, actionId).first();
}
function unpackReceipt(receipt, payloadHash) {
  if (!receipt) return null;
  if (receipt.payload_hash !== payloadHash) throw new MerchantActionError('idempotency_key_reused', 409);
  try { return JSON.parse(receipt.response_json); }
  catch { throw new MerchantActionError('action_receipt_invalid', 503); }
}
function receiptInsert(db, tenantId, actionId, payloadHash, result, conditionSql, conditionValues) {
  return db.prepare(`INSERT INTO merchant_action_receipts
      (tenant_id, action_id, payload_hash, response_json)
    SELECT ?1, ?2, ?3, ?4 WHERE ${conditionSql}`)
    .bind(tenantId, actionId, payloadHash, JSON.stringify(result), ...conditionValues);
}
function stateCas(db, tenantId, actionId, baseRevision, precondition = '1 = 1', values = []) {
  return db.prepare(`UPDATE tenant_state SET revision = revision + 1, batch_write_token = ?1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
    WHERE tenant_id = ?2 AND revision = ?3 AND (${precondition})`)
    .bind(actionId, tenantId, baseRevision, ...values);
}
function response(status, body, revision) { return { status, body: { ...body, revision } }; }

export async function applyD1MerchantAction(db, tenantId, actorId, { action, actionId, baseRevision, allowNew = true }) {
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0) throw new MerchantActionError('invalid_base_revision', 400);
  if (!/^[A-Za-z0-9_-]{16,128}$/u.test(actionId || '')) throw new MerchantActionError('invalid_action_id', 400);
  const payloadHash = await sha256(JSON.stringify(action));
  const prior = unpackReceipt(await findReceipt(db, tenantId, actionId), payloadHash);
  if (prior) return prior;
  if (!allowNew) throw new MerchantActionError('d1_write_budget_paused', 503);

  const nextRevision = baseRevision + 1;
  const token = actionId;
  const statements = [];
  let expectedResponse;
  if (action.type === 'create_product') {
    const productId = action.productId || crypto.randomUUID();
    expectedResponse = response(201, { ok: true, action: 'product.created', productId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision));
    statements.push(db.prepare(`INSERT INTO products
      (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10
      WHERE EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?11 AND revision = ?12)`)
      .bind(tenantId, productId, action.sku, action.name, action.description, action.unitCode,
        action.price, action.wholesale, action.cost, action.stock, token, nextRevision));
    if (action.stock > 0) statements.push(db.prepare(`INSERT INTO inventory_movements
      (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      SELECT ?1, ?2, ?3, ?4, 'manual_adjustment', ?5, ?6, ?7 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), productId, action.stock, actionId, actorId, new Date().toISOString()));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'product.created', ?4 WHERE EXISTS (SELECT 1 FROM products WHERE tenant_id = ?1 AND product_id = ?5)
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?6)`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId, productId, token));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM products WHERE tenant_id = ?1 AND product_id = ?5)
       AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?6)`, [productId, token]));
  } else if (action.type === 'create_product_and_purchase') {
    const productId = action.productId || crypto.randomUUID();
    const purchaseId = action.purchaseId || crypto.randomUUID();
    const occurredAt = action.occurredAt || new Date().toISOString();
    expectedResponse = response(201, { ok: true, action: 'product.created_and_purchased', productId, purchaseId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision));
    statements.push(db.prepare(`INSERT INTO products
      (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand)
      SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0
      WHERE EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?10 AND revision = ?11)`)
      .bind(tenantId, productId, action.sku, action.name, action.description, action.unitCode,
        action.retailPrice, action.wholesale, action.unitCost, token, nextRevision));
    statements.push(db.prepare(`INSERT INTO purchases
      (tenant_id, purchase_id, supplier_name, status, currency, occurred_at, created_by, idempotency_key)
      SELECT ?1, ?2, ?3, 'received', 'DZD', ?4, ?5, ?6
      WHERE EXISTS (SELECT 1 FROM products WHERE tenant_id = ?1 AND product_id = ?7)
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?8)`)
      .bind(tenantId, purchaseId, action.supplierName, occurredAt, actorId, actionId, productId, token));
    statements.push(db.prepare(`INSERT INTO purchase_items
      (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor)
      SELECT ?1, ?2, 0, ?3, ?4, ?5, ?6 WHERE changes() = 1`)
      .bind(tenantId, purchaseId, productId, action.name, action.quantity, action.unitCost));
    statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?2 AND product_id = ?3 AND active = 1 AND changes() = 1`)
      .bind(action.quantity, tenantId, productId));
    statements.push(db.prepare(`INSERT INTO inventory_movements
      (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      SELECT ?1, ?2, ?3, ?4, 'purchase', ?5, ?6, ?7 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), productId, action.quantity, purchaseId, actorId, occurredAt));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'product.created', ?4 WHERE EXISTS (SELECT 1 FROM products WHERE tenant_id = ?1 AND product_id = ?5)`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId, productId));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'purchase.created', ?4 WHERE EXISTS (SELECT 1 FROM purchases WHERE tenant_id = ?1 AND purchase_id = ?5)`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId, purchaseId));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM purchases WHERE tenant_id = ?1 AND purchase_id = ?5)
       AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?6)`, [purchaseId, token]));
  } else if (action.type === 'update_product') {
    const updates = [], values = [];
    if (action.name !== undefined) { updates.push(`name = ?${values.length + 1}`); values.push(action.name); }
    if (action.sku !== undefined) { updates.push(`sku = ?${values.length + 1}`); values.push(action.sku); }
    if (action.price !== undefined) { updates.push(`retail_price_minor = ?${values.length + 1}`); values.push(action.price); }
    if (action.wholesale !== undefined) { updates.push(`wholesale_price_minor = ?${values.length + 1}`); values.push(action.wholesale); }
    if (action.description !== undefined) { updates.push(`description = ?${values.length + 1}`); values.push(action.description); }
    if (action.unitCode !== undefined) { updates.push(`unit_code = ?${values.length + 1}`); values.push(action.unitCode); }
    if (action.cost !== undefined) { updates.push(`cost_price_minor = ?${values.length + 1}`); values.push(action.cost); }
    expectedResponse = response(200, { ok: true, action: 'product.updated', productId: action.productId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision,
      'EXISTS (SELECT 1 FROM products WHERE tenant_id = ?2 AND product_id = ?4 AND active = 1)', [action.productId]));
    const bindValues = [...values, tenantId, action.productId, token, nextRevision];
    const tenantParam = values.length + 1, productParam = values.length + 2, tokenParam = values.length + 3, revParam = values.length + 4;
    statements.push(db.prepare(`UPDATE products SET ${updates.join(', ')}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?${tenantParam} AND product_id = ?${productParam} AND active = 1
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?${tenantParam} AND batch_write_token = ?${tokenParam} AND revision = ?${revParam})`)
      .bind(...bindValues));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'product.updated', ?4 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM tenant_audit_events WHERE tenant_id = ?1 AND request_id = ?5 AND action = 'product.updated')`, [actionId]));
  } else if (action.type === 'archive_product') {
    expectedResponse = response(200, { ok: true, action: 'product.archived', productId: action.productId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision,
      'EXISTS (SELECT 1 FROM products WHERE tenant_id = ?2 AND product_id = ?4 AND active = 1)', [action.productId]));
    statements.push(db.prepare(`UPDATE products SET active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?1 AND product_id = ?2 AND active = 1
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?3 AND revision = ?4)`)
      .bind(tenantId, action.productId, token, nextRevision));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'product.archived', ?4 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM tenant_audit_events WHERE tenant_id = ?1 AND request_id = ?5 AND action = 'product.archived')`, [actionId]));
  } else if (action.type === 'adjust_stock') {
    expectedResponse = response(200, { ok: true, action: 'inventory.adjusted', productId: action.productId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision,
      'EXISTS (SELECT 1 FROM products WHERE tenant_id = ?2 AND product_id = ?4 AND active = 1 AND stock_on_hand + ?5 >= 0)',
      [action.productId, action.delta]));
    statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ?2 AND product_id = ?3 AND active = 1 AND stock_on_hand + ?1 >= 0
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?2 AND batch_write_token = ?4 AND revision = ?5)
      RETURNING stock_on_hand`)
      .bind(action.delta, tenantId, action.productId, token, nextRevision));
    statements.push(db.prepare(`INSERT INTO inventory_movements
      (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, note_ciphertext, occurred_at, actor_id)
      SELECT ?1, ?2, ?3, ?4, 'manual_adjustment', ?5, NULL, ?6, ?7 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), action.productId, action.delta, actionId, new Date().toISOString(), actorId));
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, 'inventory.adjusted', ?4 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM tenant_audit_events WHERE tenant_id = ?1 AND request_id = ?5 AND action = 'inventory.adjusted')`, [actionId]));
  } else if (action.type === 'void_sale' || action.type === 'void_purchase') {
    const isSale = action.type === 'void_sale';
    const table = isSale ? 'sales' : 'purchases';
    const idColumn = isSale ? 'sale_id' : 'purchase_id';
    const itemsTable = isSale ? 'sale_items' : 'purchase_items';
    const header = await db.prepare(`SELECT status FROM ${table} WHERE tenant_id = ?1 AND ${idColumn} = ?2`)
      .bind(tenantId, action.recordId).first();
    if (!header) {
      const body = { ok: true, action: isSale ? 'sale.voided' : 'purchase.voided', recordId: action.recordId, revision: nextRevision };
      try {
        const compact = await voidD1CompactInvoice(db, tenantId, actorId, crypto.randomUUID(), actionId,
          isSale ? 'sale' : 'purchase', action.recordId, { expectedRevision: baseRevision, payloadHash,
            response: { status: 200, body } });
        return { status: 200, body: { ...body, revision: compact.revision } };
      } catch (error) {
        if (error instanceof D1InvoiceBatchError) throw new MerchantActionError(error.code, error.code === 'product_not_found' ? 404 : 409);
        throw error;
      }
    }
    const validStatus = isSale ? 'completed' : 'received';
    if (header.status !== validStatus) throw new MerchantActionError('record_not_found_or_already_voided', 409);
    const items = await db.prepare(`SELECT product_id, quantity FROM ${itemsTable}
      WHERE tenant_id = ?1 AND ${idColumn} = ?2 ORDER BY line_number`).bind(tenantId, action.recordId).all();
    if (!items.results?.length) throw new MerchantActionError('record_not_found_or_already_voided', 409);
    const sufficient = isSale ? '1 = 1' : `NOT EXISTS (
      SELECT 1 FROM purchase_items pi JOIN products p
        ON p.tenant_id = pi.tenant_id AND p.product_id = pi.product_id
      WHERE pi.tenant_id = ?2 AND pi.purchase_id = ?4
      GROUP BY pi.product_id, p.stock_on_hand HAVING p.stock_on_hand < SUM(pi.quantity)
    )`;
    expectedResponse = response(200, { ok: true, action: isSale ? 'sale.voided' : 'purchase.voided', recordId: action.recordId }, nextRevision);
    statements.push(stateCas(db, tenantId, token, baseRevision,
      `EXISTS (SELECT 1 FROM ${table} WHERE tenant_id = ?2 AND ${idColumn} = ?4 AND status = ?5)
       AND EXISTS (SELECT 1 FROM ${itemsTable} WHERE tenant_id = ?2 AND ${idColumn} = ?4) AND (${sufficient})`,
      [action.recordId, validStatus]));
    statements.push(db.prepare(`UPDATE ${table} SET status = 'voided'
      WHERE tenant_id = ?1 AND ${idColumn} = ?2 AND status = ?3
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ?1 AND batch_write_token = ?4 AND revision = ?5)`)
      .bind(tenantId, action.recordId, validStatus, token, nextRevision));
    for (const item of items.results) {
      const delta = isSale ? item.quantity : -item.quantity;
      statements.push(db.prepare(`UPDATE products SET stock_on_hand = stock_on_hand + ?1,
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE tenant_id = ?2 AND product_id = ?3 AND (?1 > 0 OR stock_on_hand >= -?1)
          AND changes() = 1
          AND EXISTS (SELECT 1 FROM ${table} WHERE tenant_id = ?2 AND ${idColumn} = ?4 AND status = 'voided')`)
        .bind(delta, tenantId, item.product_id, action.recordId));
      statements.push(db.prepare(`INSERT INTO inventory_movements
        (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
        SELECT ?1, ?2, ?3, ?4, 'return', ?5, ?6, ?7 WHERE changes() = 1`)
        .bind(tenantId, crypto.randomUUID(), item.product_id, delta, action.recordId, actorId, new Date().toISOString()));
    }
    statements.push(db.prepare(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      SELECT ?1, ?2, ?3, '${isSale ? 'sale.voided' : 'purchase.voided'}', ?4 WHERE changes() = 1`)
      .bind(tenantId, crypto.randomUUID(), actorId, actionId));
    statements.push(receiptInsert(db, tenantId, actionId, payloadHash, expectedResponse,
      `EXISTS (SELECT 1 FROM tenant_audit_events WHERE tenant_id = ?1 AND request_id = ?5 AND action = '${isSale ? 'sale.voided' : 'purchase.voided'}')`, [actionId]));
  } else {
    throw new MerchantActionError('offline_action_unsupported', 400);
  }

  let result;
  try { result = await db.batch(statements); }
  catch (error) {
    const duplicate = unpackReceipt(await findReceipt(db, tenantId, actionId), payloadHash);
    if (duplicate) return duplicate;
    const state = await db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?1').bind(tenantId).first();
    if (Number(state?.revision) !== baseRevision) throw new MerchantActionError('revision_conflict', 409);
    if (action.type === 'adjust_stock') throw new MerchantActionError('stock_conflict', 409);
    if (action.type === 'void_purchase') {
      const insufficient = await db.prepare(`SELECT 1 FROM purchase_items pi JOIN products p
        ON p.tenant_id = pi.tenant_id AND p.product_id = pi.product_id
        WHERE pi.tenant_id = ?1 AND pi.purchase_id = ?2
        GROUP BY pi.product_id, p.stock_on_hand HAVING p.stock_on_hand < SUM(pi.quantity) LIMIT 1`)
        .bind(tenantId, action.recordId).first();
      if (insufficient) throw new MerchantActionError('stock_conflict', 409);
    }
    if (action.type === 'update_product' || action.type === 'archive_product' || action.type.startsWith('void_'))
      throw new MerchantActionError('record_not_found_or_conflict', 409);
    throw new MerchantActionError('action_conflict', 409);
  }
  if (!changes(result?.[0])) {
    const duplicate = unpackReceipt(await findReceipt(db, tenantId, actionId), payloadHash);
    if (duplicate) return duplicate;
    const state = await db.prepare('SELECT revision FROM tenant_state WHERE tenant_id = ?1').bind(tenantId).first();
    if (Number(state?.revision) !== baseRevision) throw new MerchantActionError('revision_conflict', 409);
    if (action.type === 'adjust_stock') throw new MerchantActionError('stock_conflict', 409);
    if (action.type === 'void_purchase') {
      const insufficient = await db.prepare(`SELECT 1 FROM purchase_items pi JOIN products p
        ON p.tenant_id = pi.tenant_id AND p.product_id = pi.product_id
        WHERE pi.tenant_id = ?1 AND pi.purchase_id = ?2
        GROUP BY pi.product_id, p.stock_on_hand HAVING p.stock_on_hand < SUM(pi.quantity) LIMIT 1`)
        .bind(tenantId, action.recordId).first();
      if (insufficient) throw new MerchantActionError('stock_conflict', 409);
    }
    throw new MerchantActionError('record_not_found_or_conflict', 409);
  }
  const receipt = unpackReceipt(await findReceipt(db, tenantId, actionId), payloadHash);
  if (!receipt) throw new MerchantActionError('action_receipt_missing', 503);
  return receipt;
}
