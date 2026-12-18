import { recordTenantInvoice } from './repository.js';
import { recordPostgresTenantContext } from './diagnostics.js';

export class TenantDataError extends Error {
  constructor(code) {
    super(code);
    this.name = 'TenantDataError';
    this.code = code;
  }
}

export async function tenantTransaction(client, tenantId, callback, lockTenantState = false) {
  if (typeof tenantId !== 'string' || tenantId.length < 8 || tenantId.length > 64) {
    throw new TenantDataError('invalid_tenant');
  }
  await client.query('BEGIN');
  try {
    await client.query("SELECT set_config('app.tenant_id', $1, true)", [tenantId]);
    if (lockTenantState) {
      const state = await client.query('SELECT revision FROM tenant_state WHERE tenant_id = $1 FOR UPDATE', [tenantId]);
      if (!state.rows[0]) throw new TenantDataError('tenant_not_initialized');
    }
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { /* preserve the original failure */ }
    throw error;
  }
}

function number(value) {
  return value == null ? value : Number(value);
}

function parseJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string') return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch { return []; }
}

function compactRecords(rows) {
  const records = [];
  for (const row of rows || []) {
    const payload = typeof row.payload_json === 'string' ? JSON.parse(row.payload_json) : row.payload_json;
    const voidedIds = new Set(row.voided_ids || []);
    for (const [index, invoice] of (payload?.invoices || []).entries()) {
      const isSale = invoice.type === 'sale';
      const items = (invoice.items || []).map(item => isSale
        ? { productId: item.productId, name: item.productNameSnapshot, quantity: Number(item.quantity),
          unitPriceMinor: Number(item.unitPriceMinor), unitCostMinor: item.unitCostMinor == null ? null : Number(item.unitCostMinor) }
        : { productId: item.productId, name: item.productNameSnapshot, quantity: Number(item.quantity),
          unitCostMinor: Number(item.unitCostMinor) });
      const total = items.reduce((sum, item) => sum + item.quantity * (isSale ? item.unitPriceMinor : item.unitCostMinor), 0);
      records.push({ ...(isSale ? { sale_id: invoice.invoiceId, customer_type: invoice.customerType || 'retail' }
        : { purchase_id: invoice.invoiceId, supplier_name: invoice.supplierName }),
        status: voidedIds.has(invoice.invoiceId) ? 'voided' : (isSale ? 'completed' : 'received'),
        currency: invoice.currency || 'DZD', occurred_at: invoice.occurredAt, total_minor: total, items,
        _compact: true, _batch_id: row.batch_id, _batch_index: index });
    }
  }
  return records;
}

export async function ensureTenantState(client, tenantId) {
  return tenantTransaction(client, tenantId, async tx => {
    await tx.query('INSERT INTO tenant_state (tenant_id) VALUES ($1) ON CONFLICT (tenant_id) DO NOTHING', [tenantId]);
    return { tenantId };
  });
}

export async function deleteTenantState(client, tenantId) {
  return tenantTransaction(client, tenantId, async tx => {
    await tx.query('DELETE FROM tenant_state WHERE tenant_id = $1', [tenantId]);
  });
}

export async function loadTenantWorkspace(client, tenantId, diagnostics = {}) {
  return tenantTransaction(client, tenantId, async tx => {
    const [statsResult, productsResult, salesResult, purchasesResult, summaryResult, compactResult] = await Promise.all([
      tx.query(`SELECT COUNT(*)::int AS product_count,
          COALESCE(SUM(stock_on_hand), 0)::bigint AS total_stock,
          COUNT(*) FILTER (WHERE stock_on_hand <= 5)::int AS low_stock_count
        FROM products WHERE tenant_id = $1 AND active = TRUE`, [tenantId]),
      tx.query(`SELECT product_id, sku, name, description, unit_code, currency,
          retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand, active, updated_at
        FROM products WHERE tenant_id = $1 AND active = TRUE ORDER BY updated_at DESC LIMIT 1000`, [tenantId]),
      tx.query(`SELECT s.sale_id, s.status, s.customer_type, s.currency, s.occurred_at,
          COALESCE(SUM(i.quantity * i.unit_price_minor), 0)::bigint AS total_minor,
          (SELECT COALESCE(json_agg(json_build_object(
            'productId', si.product_id, 'name', si.product_name_snapshot,
            'quantity', si.quantity, 'unitPriceMinor', si.unit_price_minor
          ) ORDER BY si.line_number), '[]'::json)
           FROM sale_items si WHERE si.tenant_id = s.tenant_id AND si.sale_id = s.sale_id) AS items_json
        FROM sales s LEFT JOIN sale_items i ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id
        WHERE s.tenant_id = $1
        GROUP BY s.tenant_id, s.sale_id
        ORDER BY s.occurred_at DESC LIMIT 200`, [tenantId]),
      tx.query(`SELECT p.purchase_id, p.supplier_name, p.status, p.currency, p.occurred_at,
          COALESCE(SUM(i.quantity * i.unit_cost_minor), 0)::bigint AS total_minor,
          (SELECT COALESCE(json_agg(json_build_object(
            'productId', pi.product_id, 'name', pi.product_name_snapshot,
            'quantity', pi.quantity, 'unitCostMinor', pi.unit_cost_minor
          ) ORDER BY pi.line_number), '[]'::json)
           FROM purchase_items pi WHERE pi.tenant_id = p.tenant_id AND pi.purchase_id = p.purchase_id) AS items_json
        FROM purchases p LEFT JOIN purchase_items i ON i.tenant_id = p.tenant_id AND i.purchase_id = p.purchase_id
        WHERE p.tenant_id = $1
        GROUP BY p.tenant_id, p.purchase_id
        ORDER BY p.occurred_at DESC LIMIT 200`, [tenantId]),
      tx.query(`SELECT
          (SELECT COUNT(*)::int FROM sales WHERE tenant_id = $1 AND status = 'completed') AS completed_sales,
          (SELECT COALESCE(SUM(i.quantity * i.unit_price_minor), 0)::bigint FROM sales s JOIN sale_items i
            ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id
            WHERE s.tenant_id = $1 AND s.status = 'completed') AS sales_total_minor,
          (SELECT COUNT(*)::int FROM purchases WHERE tenant_id = $1 AND status = 'received') AS completed_purchases,
          (SELECT COALESCE(SUM(i.quantity * i.unit_cost_minor), 0)::bigint FROM purchases p JOIN purchase_items i
            ON i.tenant_id = p.tenant_id AND i.purchase_id = p.purchase_id
            WHERE p.tenant_id = $1 AND p.status = 'received') AS purchase_total_minor,
          revision AS current_revision
        FROM tenant_state WHERE tenant_id = $1`, [tenantId]),
      tx.query(`SELECT b.batch_id, b.payload_json,
          COALESCE(array_agg(v.invoice_id) FILTER (WHERE v.invoice_id IS NOT NULL), ARRAY[]::text[]) AS voided_ids
        FROM tenant_invoice_batches b LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id AND v.invoice_id IN (
          SELECT invoice->>'invoiceId' FROM jsonb_array_elements(b.payload_json->'invoices') invoice
        )
        WHERE b.tenant_id = $1 GROUP BY b.tenant_id, b.batch_id ORDER BY b.created_at DESC`, [tenantId]),
    ]);
    const compact = compactRecords(compactResult.rows);
    if (diagnostics.trace) {
      const observedRecord = diagnostics.recordId
        ? compact.find(record => record.sale_id === diagnostics.recordId || record.purchase_id === diagnostics.recordId) : null;
      await recordPostgresTenantContext(tx, diagnostics.trace, {
        stage: 'workspace-context-after-compact-read', tenantId, recordId: diagnostics.recordId,
        recordType: diagnostics.recordType, table: 'public.tenant_invoice_batches',
        route: diagnostics.route || 'workspace-overview', origin: diagnostics.origin,
        originHeader: diagnostics.originHeader,
        observed: { compact_batch_rows: compactResult.rows?.length || 0, compact_invoice_records: compact.length,
          record_id_in_compact_result: Boolean(observedRecord), record_status: observedRecord?.status || null },
      });
    }
    const toRecords = result => (result.rows || []).map(row => {
      const { items_json: itemsJson, ...safe } = row;
      return {
        ...safe,
        total_minor: number(safe.total_minor),
        items: parseJsonArray(itemsJson),
      };
    });
    const stats = statsResult.rows[0] || { product_count: 0, total_stock: 0, low_stock_count: 0 };
    const summary = summaryResult.rows[0] || {
      completed_sales: 0, sales_total_minor: 0, completed_purchases: 0, purchase_total_minor: 0, current_revision: 0,
    };
    const { current_revision: revision, ...summaryValues } = summary;
    const compactSales = compact.filter(record => record.sale_id);
    const compactPurchases = compact.filter(record => record.purchase_id);
    for (const sale of compactSales.filter(record => record.status === 'completed')) {
      summaryValues.completed_sales = Number(summaryValues.completed_sales || 0) + 1;
      summaryValues.sales_total_minor = Number(summaryValues.sales_total_minor || 0) + sale.total_minor;
    }
    for (const purchase of compactPurchases.filter(record => record.status === 'received')) {
      summaryValues.completed_purchases = Number(summaryValues.completed_purchases || 0) + 1;
      summaryValues.purchase_total_minor = Number(summaryValues.purchase_total_minor || 0) + purchase.total_minor;
    }
    const sortRecent = records => records.sort((a, b) => String(b.occurred_at).localeCompare(String(a.occurred_at))).slice(0, 200);
    return {
      revision: Number(revision || 0),
      stats: { ...stats, total_stock: number(stats.total_stock) },
      products: (productsResult.rows || []).map(row => ({
        ...row,
        retail_price_minor: number(row.retail_price_minor),
        wholesale_price_minor: number(row.wholesale_price_minor),
        cost_price_minor: number(row.cost_price_minor),
        stock_on_hand: number(row.stock_on_hand),
        active: row.active === true,
      })),
      sales: sortRecent([...toRecords(salesResult), ...compactSales]),
      purchases: sortRecent([...toRecords(purchasesResult), ...compactPurchases]),
      summary: {
        ...summaryValues,
        sales_total_minor: number(summaryValues.sales_total_minor),
        purchase_total_minor: number(summaryValues.purchase_total_minor),
      },
    };
  });
}

export async function loadTenantSalesTrend(client, tenantId, range) {
  const periods = {
    day: {
      key: "to_char(date_trunc('hour', s.occurred_at + interval '1 hour'), 'YYYY-MM-DD HH24')",
      start: "date_trunc('day', now() + interval '1 hour') - interval '1 day'",
      end: "date_trunc('day', now() + interval '1 hour') + interval '1 day'",
    },
    week: {
      key: "to_char(date_trunc('day', s.occurred_at + interval '1 hour'), 'YYYY-MM-DD')",
      start: "date_trunc('day', now() + interval '1 hour') - interval '13 days'",
      end: "date_trunc('day', now() + interval '1 hour') + interval '1 day'",
    },
    month: {
      key: "to_char(date_trunc('day', s.occurred_at + interval '1 hour'), 'YYYY-MM-DD')",
      start: "date_trunc('month', now() + interval '1 hour') - interval '1 month'",
      end: "date_trunc('month', now() + interval '1 hour') + interval '1 month'",
    },
    year: {
      key: "to_char(date_trunc('month', s.occurred_at + interval '1 hour'), 'YYYY-MM')",
      start: "date_trunc('year', now() + interval '1 hour') - interval '1 year'",
      end: "date_trunc('year', now() + interval '1 hour') + interval '1 year'",
    },
  };
  const period = periods[range];
  if (!period) throw new TypeError('invalid_analytics_range');
  return tenantTransaction(client, tenantId, async tx => {
    const timeExpression = "(i.value->>'occurredAt')::timestamptz";
    const compactKey = period.key.replaceAll('s.occurred_at', timeExpression);
    const [result, compactResult] = await Promise.all([
      tx.query(`SELECT ${period.key} AS period_key,
          COALESCE(SUM(i.quantity * i.unit_price_minor), 0)::bigint AS total_minor,
          COUNT(DISTINCT s.sale_id)::int AS sales_count
        FROM sales s JOIN sale_items i ON i.tenant_id = s.tenant_id AND i.sale_id = s.sale_id
        WHERE s.tenant_id = $1 AND s.status = 'completed'
          AND s.occurred_at >= (${period.start}) AND s.occurred_at < (${period.end})
        GROUP BY period_key ORDER BY period_key`, [tenantId]),
      tx.query(`SELECT ${compactKey} AS period_key,
          COALESCE(SUM((item.value->>'quantity')::bigint * (item.value->>'unitPriceMinor')::bigint), 0)::bigint AS total_minor,
          COUNT(DISTINCT i.value->>'invoiceId')::int AS sales_count
        FROM tenant_invoice_batches b
        CROSS JOIN LATERAL jsonb_array_elements(b.payload_json->'invoices') i(value)
        LEFT JOIN tenant_invoice_voids v ON v.tenant_id = b.tenant_id AND v.invoice_id = i.value->>'invoiceId'
        LEFT JOIN LATERAL jsonb_array_elements(i.value->'items') item(value) ON TRUE
        WHERE b.tenant_id = $1 AND i.value->>'type' = 'sale' AND v.invoice_id IS NULL
          AND ${timeExpression} >= (${period.start}) AND ${timeExpression} < (${period.end})
        GROUP BY period_key ORDER BY period_key`, [tenantId]),
    ]);
    const merged = new Map();
    for (const row of [...(result.rows || []), ...(compactResult.rows || [])]) {
      const point = merged.get(row.period_key) || { period_key: row.period_key, total_minor: 0, sales_count: 0 };
      point.total_minor += Number(row.total_minor || 0);
      point.sales_count += Number(row.sales_count || 0);
      merged.set(row.period_key, point);
    }
    return { range, points: [...merged.values()].sort((a, b) => a.period_key.localeCompare(b.period_key)) };
  });
}

async function bumpRevisionAndAudit(tx, tenantId, auditId, actorId, action, requestId, increment = 1) {
  await tx.query(`UPDATE tenant_state SET revision = revision + $1, updated_at = now() WHERE tenant_id = $2`, [increment, tenantId]);
  await tx.query(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
    VALUES ($1, $2, $3, $4, $5)`, [tenantId, auditId, actorId || null, action, requestId]);
}

export async function createTenantProduct(client, tenantId, data) {
  return tenantTransaction(client, tenantId, async tx => {
    await tx.query(`INSERT INTO products
        (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor,
         wholesale_price_minor, cost_price_minor, stock_on_hand)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [
      tenantId, data.productId, data.sku, data.name, data.description, data.unitCode,
      data.price, data.wholesale, data.cost, data.stock,
    ]);
    const occurredAt = new Date().toISOString();
    if (data.stock > 0) {
      await tx.query(`INSERT INTO inventory_movements
          (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
        VALUES ($1,$2,$3,$4,'manual_adjustment',$3,$5,$6)`, [
        tenantId, data.movementId, data.productId, data.stock, data.actorId || null, occurredAt,
      ]);
    }
    await bumpRevisionAndAudit(tx, tenantId, data.auditId, data.actorId, 'product.created', data.requestId);
    return { productId: data.productId };
  }, true);
}

export async function createTenantProductAndPurchase(client, tenantId, data) {
  return tenantTransaction(client, tenantId, async tx => {
    await tx.query(`INSERT INTO products
        (tenant_id, product_id, sku, name, description, unit_code, retail_price_minor,
         wholesale_price_minor, cost_price_minor, stock_on_hand)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,0)`, [
      tenantId, data.productId, data.sku, data.name, data.description, data.unitCode,
      data.retailPrice, data.wholesale, data.unitCost,
    ]);
    await tx.query(`INSERT INTO purchases
        (tenant_id, purchase_id, supplier_name, status, currency, occurred_at, created_by, idempotency_key)
      VALUES ($1,$2,$3,'received','DZD',$4,$5,$6)`, [
      tenantId, data.purchaseId, data.supplierName, data.occurredAt, data.actorId || null, data.idempotencyKey,
    ]);
    await tx.query(`INSERT INTO purchase_items
        (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor)
      VALUES ($1,$2,0,$3,$4,$5,$6)`, [
      tenantId, data.purchaseId, data.productId, data.name, data.quantity, data.unitCost,
    ]);
    const stock = await tx.query(`UPDATE products SET stock_on_hand = stock_on_hand + $1, updated_at = now()
      WHERE tenant_id = $2 AND product_id = $3 AND active = TRUE RETURNING product_id`, [
      data.quantity, tenantId, data.productId,
    ]);
    if (stock.rowCount !== 1) throw new TenantDataError('product_not_found');
    await tx.query(`INSERT INTO inventory_movements
        (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      VALUES ($1,$2,$3,$4,'purchase',$5,$6,$7)`, [
      tenantId, data.movementId, data.productId, data.quantity, data.purchaseId, data.actorId || null, data.occurredAt,
    ]);
    await tx.query('UPDATE tenant_state SET revision = revision + 2, updated_at = now() WHERE tenant_id = $1', [tenantId]);
    await tx.query(`INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id)
      VALUES ($1,$2,$3,'product.created',$4),($1,$5,$3,'purchase.created',$6)`, [
      tenantId, data.productAuditId, data.actorId || null, data.requestId,
      data.purchaseAuditId, data.idempotencyKey,
    ]);
    return { productId: data.productId, purchaseId: data.purchaseId };
  }, true);
}

export async function updateTenantProduct(client, tenantId, data) {
  const columnMap = {
    name: 'name', sku: 'sku', price: 'retail_price_minor', wholesale: 'wholesale_price_minor',
    description: 'description', unitCode: 'unit_code', cost: 'cost_price_minor',
  };
  const fields = Object.keys(columnMap).filter(key => data[key] !== undefined);
  if (!fields.length) throw new TenantDataError('invalid_product_update');
  return tenantTransaction(client, tenantId, async tx => {
    const values = [tenantId, data.productId];
    const setters = fields.map(key => {
      values.push(data[key]);
      return `${columnMap[key]} = $${values.length}`;
    });
    const updated = await tx.query(`UPDATE products SET ${setters.join(', ')}, updated_at = now()
      WHERE tenant_id = $1 AND product_id = $2 AND active = TRUE RETURNING product_id`, values);
    if (updated.rowCount !== 1) throw new TenantDataError('product_not_found');
    await bumpRevisionAndAudit(tx, tenantId, data.auditId, data.actorId, 'product.updated', data.requestId);
    return { productId: data.productId };
  }, true);
}

export async function archiveTenantProduct(client, tenantId, data) {
  return tenantTransaction(client, tenantId, async tx => {
    const archived = await tx.query(`UPDATE products SET active = FALSE, updated_at = now()
      WHERE tenant_id = $1 AND product_id = $2 AND active = TRUE RETURNING product_id`, [tenantId, data.productId]);
    if (archived.rowCount !== 1) throw new TenantDataError('product_not_found');
    await bumpRevisionAndAudit(tx, tenantId, data.auditId, data.actorId, 'product.archived', data.requestId);
    return { productId: data.productId };
  }, true);
}

export async function voidTenantInvoice(client, tenantId, data) {
  const isSale = data.type === 'sale';
  if (!isSale && data.type !== 'purchase') throw new TenantDataError('invalid_invoice_type');
  const table = isSale ? 'sales' : 'purchases';
  const idColumn = isSale ? 'sale_id' : 'purchase_id';
  const itemsTable = isSale ? 'sale_items' : 'purchase_items';
  const expectedStatus = isSale ? 'completed' : 'received';
  return tenantTransaction(client, tenantId, async tx => {
    await recordPostgresTenantContext(tx, data.trace, {
      stage: 'return-context-before-legacy-lookup', tenantId, recordId: data.recordId,
      recordType: data.type, table: `public.${table}`, route: data.route, origin: data.origin,
      originHeader: data.originHeader,
    });
    const header = await tx.query(`SELECT ${idColumn} AS record_id, status FROM ${table}
      WHERE tenant_id = $1 AND ${idColumn} = $2 FOR UPDATE`, [tenantId, data.recordId]);
    if (!header.rows[0]) return null;
    if (header.rows[0].status !== expectedStatus) {
      throw new TenantDataError('record_not_found_or_already_voided');
    }
    const items = await tx.query(`SELECT product_id, quantity FROM ${itemsTable}
      WHERE tenant_id = $1 AND ${idColumn} = $2 ORDER BY product_id FOR UPDATE`, [tenantId, data.recordId]);
    if (!items.rows.length) throw new TenantDataError('record_not_found_or_already_voided');
    const productIds = items.rows.map(row => row.product_id);
    const products = await tx.query(`SELECT product_id, stock_on_hand FROM products
      WHERE tenant_id = $1 AND product_id = ANY($2::text[]) ORDER BY product_id FOR UPDATE`, [tenantId, productIds]);
    const byId = new Map(products.rows.map(row => [row.product_id, number(row.stock_on_hand)]));
    if (byId.size !== productIds.length) throw new TenantDataError('product_not_found');
    if (!isSale && items.rows.some(item => byId.get(item.product_id) < number(item.quantity))) {
      throw new TenantDataError('stock_conflict');
    }
    const changed = await tx.query(`UPDATE ${table} SET status = 'voided'
      WHERE tenant_id = $1 AND ${idColumn} = $2 AND status = $3 RETURNING ${idColumn}`,
    [tenantId, data.recordId, expectedStatus]);
    if (changed.rowCount !== 1) throw new TenantDataError('record_not_found_or_already_voided');
    for (const item of items.rows) {
      const quantity = number(item.quantity);
      const delta = isSale ? quantity : -quantity;
      const updated = await tx.query(`UPDATE products SET stock_on_hand = stock_on_hand + $1, updated_at = now()
        WHERE tenant_id = $2 AND product_id = $3 AND stock_on_hand + $1 >= 0 RETURNING product_id`,
      [delta, tenantId, item.product_id]);
      if (updated.rowCount !== 1) throw new TenantDataError('stock_conflict');
      await tx.query(`INSERT INTO inventory_movements
          (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
        VALUES ($1,$2,$3,$4,'return',$5,$6,$7)`, [
        tenantId, `${data.auditId}-movement-${crypto.randomUUID()}`, item.product_id,
        delta, data.recordId, data.actorId || null, data.occurredAt,
      ]);
    }
    await bumpRevisionAndAudit(tx, tenantId, data.auditId, data.actorId,
      isSale ? 'sale.voided' : 'purchase.voided', data.requestId);
    return { recordId: data.recordId };
  }, true);
}

export async function recordTenantInvoiceAction(client, tenantId, data) {
  return recordTenantInvoice(client, {
    tenantId,
    type: data.type,
    recordId: data.recordId,
    idempotencyKey: data.idempotencyKey,
    occurredAt: data.occurredAt,
    createdBy: data.actorId,
    supplierName: data.supplierName,
    items: data.items.map(item => ({
      productId: item.productId,
      quantity: item.quantity,
      unitPriceMinor: item.unitPrice,
    })),
  });
}

export async function adjustTenantStock(client, tenantId, data) {
  return tenantTransaction(client, tenantId, async tx => {
    const changed = await tx.query(`UPDATE products SET stock_on_hand = stock_on_hand + $1, updated_at = now()
      WHERE tenant_id = $2 AND product_id = $3 AND active = TRUE AND stock_on_hand + $1 >= 0
      RETURNING stock_on_hand`, [data.delta, tenantId, data.productId]);
    if (changed.rowCount !== 1) throw new TenantDataError('stock_conflict');
    await tx.query(`INSERT INTO inventory_movements
        (tenant_id, movement_id, product_id, quantity_delta, reason, note_ciphertext, occurred_at)
      VALUES ($1,$2,$3,$4,'manual_adjustment',NULL,$5)`, [
      tenantId, data.movementId, data.productId, data.delta, data.occurredAt,
    ]);
    await bumpRevisionAndAudit(tx, tenantId, data.auditId, data.actorId, 'inventory.adjusted', data.requestId);
    return { stock: number(changed.rows[0].stock_on_hand) };
  }, true);
}
