import { withHyperdriveClient } from './hyperdrive-client.js';

const MAX_LINES_PER_INVOICE = 40;

export class TenantInvoiceError extends Error {
  constructor(code) {
    super(code);
    this.name = 'TenantInvoiceError';
    this.code = code;
  }
}

function buildValues(rows, width) {
  let parameter = 1;
  const values = [];
  const placeholders = rows.map(row => `(${row.map(() => `$${parameter++}`).join(', ')})`);
  for (const row of rows) values.push(...row);
  if (width !== rows[0]?.length) throw new TypeError('Invoice parameter shape is invalid.');
  return { placeholders: placeholders.join(', '), values };
}

/**
 * Persist a sale or purchase and every stock/ledger effect atomically.
 * The database RLS context is transaction-local and always server-supplied.
 */
export async function recordTenantInvoiceThroughHyperdrive(env, input) {
  return withHyperdriveClient(env, client => recordTenantInvoice(client, input));
}

export async function recordTenantInvoice(client, input) {
  const { tenantId, type, recordId, idempotencyKey, occurredAt, createdBy, items } = input || {};
  if (typeof tenantId !== 'string' || tenantId.length < 8 || tenantId.length > 64
    || !['sale', 'purchase'].includes(type)
    || typeof recordId !== 'string' || !recordId
    || typeof idempotencyKey !== 'string' || idempotencyKey.length < 16
    || !Array.isArray(items) || items.length < 1 || items.length > MAX_LINES_PER_INVOICE) {
    throw new TenantInvoiceError('invalid_invoice');
  }
  if (type === 'purchase' && (typeof input.supplierName !== 'string' || !input.supplierName.trim())) {
    throw new TenantInvoiceError('invalid_supplier');
  }
  const seen = new Set();
  for (const item of items) {
    if (typeof item?.productId !== 'string' || !item.productId || seen.has(item.productId)
      || !Number.isSafeInteger(item.quantity) || item.quantity < 1
      || !Number.isSafeInteger(item.unitPriceMinor) || item.unitPriceMinor < 0) {
      throw new TenantInvoiceError('invalid_invoice_line');
    }
    seen.add(item.productId);
  }

  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    const tenantState = await client.query('SELECT revision FROM tenant_state WHERE tenant_id = $1 FOR UPDATE', [tenantId]);
    if (!tenantState.rows.length) throw new TenantInvoiceError('tenant_not_initialized');
    const productIds = items.map(item => item.productId);
    const productResult = await client.query(`SELECT product_id, name, stock_on_hand, cost_price_minor
      FROM products WHERE product_id = ANY($1::text[]) AND active = TRUE FOR UPDATE`, [productIds]);
    const products = new Map(productResult.rows.map(row => [row.product_id, row]));
    if (products.size !== items.length) throw new TenantInvoiceError('product_not_found');
    if (type === 'sale' && items.some(item => Number(products.get(item.productId).stock_on_hand) < item.quantity)) {
      throw new TenantInvoiceError('stock_conflict');
    }

    if (type === 'sale') {
      await client.query(`INSERT INTO sales
        (tenant_id, sale_id, customer_type, occurred_at, created_by, idempotency_key)
        VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, recordId, input.customerType || 'retail', occurredAt, createdBy || null, idempotencyKey]);
    } else {
      await client.query(`INSERT INTO purchases
        (tenant_id, purchase_id, supplier_name, occurred_at, created_by, idempotency_key)
        VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, recordId, input.supplierName.trim(), occurredAt, createdBy || null, idempotencyKey]);
    }

    const lineTable = type === 'sale' ? 'sale_items' : 'purchase_items';
    const lineRows = items.map((item, lineNumber) => {
      const product = products.get(item.productId);
      return type === 'sale'
        ? [tenantId, recordId, lineNumber, item.productId, product.name, item.quantity, item.unitPriceMinor, product.cost_price_minor]
        : [tenantId, recordId, lineNumber, item.productId, product.name, item.quantity, item.unitPriceMinor];
    });
    const lineInsert = buildValues(lineRows, type === 'sale' ? 8 : 7);
    await client.query(type === 'sale'
      ? `INSERT INTO sale_items
          (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor, unit_cost_minor)
        VALUES ${lineInsert.placeholders}`
      : `INSERT INTO purchase_items
          (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor)
        VALUES ${lineInsert.placeholders}`,
    lineInsert.values);

    const stockRows = items.map(item => type === 'sale'
      ? [item.productId, item.quantity, null]
      : [item.productId, item.quantity, item.unitPriceMinor]);
    const stockValues = buildValues(stockRows, 3);
    const stockPlaceholderRows = stockRows.map((_, rowIndex) => {
      const first = rowIndex * 3 + 1;
      return `($${first}::text, $${first + 1}::bigint, $${first + 2}::bigint)`;
    }).join(', ');
    const stockResult = await client.query(`UPDATE products AS p
      SET stock_on_hand = p.stock_on_hand ${type === 'sale' ? '-' : '+'} v.quantity,
          cost_price_minor = CASE WHEN $${stockValues.values.length + 1}::boolean
            THEN p.cost_price_minor ELSE v.unit_cost_minor END,
          updated_at = now()
      FROM (VALUES ${stockPlaceholderRows}) AS v(product_id, quantity, unit_cost_minor)
      WHERE p.tenant_id = $${stockValues.values.length + 2}
        AND p.product_id = v.product_id AND p.active = TRUE
        ${type === 'sale' ? 'AND p.stock_on_hand >= v.quantity' : ''}
      RETURNING p.product_id`,
    [...stockValues.values, type === 'sale', tenantId]);
    if (stockResult.rowCount !== items.length) throw new TenantInvoiceError('stock_conflict');

    const movementRows = items.map((item, index) => [
      tenantId,
      `${recordId}-movement-${index}`,
      item.productId,
      type === 'sale' ? -item.quantity : item.quantity,
      type,
      recordId,
      createdBy || null,
      occurredAt,
    ]);
    const movementValues = buildValues(movementRows, 8);
    await client.query(`INSERT INTO inventory_movements
      (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      VALUES ${movementValues.placeholders}`, movementValues.values);

    await client.query('UPDATE tenant_state SET revision = revision + 1, updated_at = now() WHERE tenant_id = $1', [tenantId]);
    await client.query(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      VALUES ($1, $2, $3, $4, $5)`, [
      tenantId,
      `${recordId}-audit`,
      createdBy || null,
      type === 'sale' ? 'sale.created' : 'purchase.created',
      idempotencyKey,
    ]);
    await client.query('COMMIT');
    return { recordId, revisionUpdated: true };
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* keep the original error */ }
    throw error;
  }
}
