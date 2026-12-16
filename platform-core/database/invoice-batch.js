export const MAX_INVOICES_PER_BATCH = 400;
export const MAX_LINES_PER_INVOICE_BATCH = 40;
export const MAX_DISTINCT_PRODUCTS_PER_BATCH = 100;
export const MAX_INVOICE_BATCH_BYTES = 1_000_000;
const encoder = new TextEncoder();

const fail = code => { throw new TypeError(code); };
const boundedId = (value, min = 8, max = 128) =>
  typeof value === 'string' && value.length >= min && value.length <= max && /^[A-Za-z0-9_-]+$/u.test(value);
const validTimestamp = value => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/u.test(value)
  && Number.isFinite(Date.parse(value));
const validMoney = value => Number.isSafeInteger(value) && value >= 0 && value <= 100_000_000_000;

/**
 * Canonical, bounded payload for one immutable offline-sync invoice batch.
 * Each invoice keeps its own stable ID and item snapshots; callers persist the
 * returned payload as one tenant_invoice_batches row.
 */
export function packTenantInvoiceBatch(input) {
  if (!input || !boundedId(input.tenantId) || !boundedId(input.batchId)
    || !boundedId(input.requestId, 16, 128)
    || !Number.isSafeInteger(input.baseRevision) || input.baseRevision < 0
    || !Array.isArray(input.invoices) || input.invoices.length < 1
    || input.invoices.length > MAX_INVOICES_PER_BATCH) fail('invalid_invoice_batch');

  const invoiceIds = new Set();
  const batchProductIds = new Set();
  const invoices = input.invoices.map((invoice) => {
    if (!invoice || !boundedId(invoice.invoiceId, 8, 128)
      || invoiceIds.has(invoice.invoiceId)
      || !['sale', 'purchase'].includes(invoice.type)
      || (invoice.customerType != null && !['retail', 'wholesale'].includes(invoice.customerType))
      || !validTimestamp(invoice.occurredAt)
      || !Array.isArray(invoice.items) || invoice.items.length < 1
      || invoice.items.length > MAX_LINES_PER_INVOICE_BATCH) fail('invalid_invoice_batch_record');
    invoiceIds.add(invoice.invoiceId);
    if (invoice.type === 'purchase'
      && (typeof invoice.supplierName !== 'string' || !invoice.supplierName.trim() || invoice.supplierName.length > 160)) {
      fail('invalid_invoice_supplier');
    }

    const itemIds = new Set();
    let totalMinor = 0;
    const items = invoice.items.map((item) => {
      if (!item || !boundedId(item.productId, 1, 64) || itemIds.has(item.productId)
        || typeof item.productNameSnapshot !== 'string' || !item.productNameSnapshot.trim()
        || item.productNameSnapshot.length > 120
        || !Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > 100_000
        || !validMoney(item.unitPriceMinor)
        || (invoice.type === 'sale' && item.unitCostMinor !== null && !validMoney(item.unitCostMinor))
        || (invoice.type === 'purchase' && !validMoney(item.unitCostMinor))) fail('invalid_invoice_batch_line');
      itemIds.add(item.productId);
      batchProductIds.add(item.productId);
      if (batchProductIds.size > MAX_DISTINCT_PRODUCTS_PER_BATCH) fail('invoice_batch_too_many_products');
      totalMinor += item.quantity * (invoice.type === 'sale' ? item.unitPriceMinor : item.unitCostMinor);
      if (!Number.isSafeInteger(totalMinor)) fail('invalid_invoice_total');
      return {
        productId: item.productId,
        productNameSnapshot: item.productNameSnapshot,
        quantity: item.quantity,
        unitPriceMinor: item.unitPriceMinor,
        unitCostMinor: item.unitCostMinor ?? null,
      };
    });

    return {
      invoiceId: invoice.invoiceId,
      type: invoice.type,
      customerType: invoice.type === 'sale' ? (invoice.customerType || 'retail') : null,
      occurredAt: invoice.occurredAt,
      createdBy: boundedId(invoice.createdBy, 1, 128) ? invoice.createdBy : null,
      supplierName: invoice.type === 'purchase' ? invoice.supplierName.trim() : null,
      currency: typeof invoice.currency === 'string' && /^[A-Z]{3}$/u.test(invoice.currency) ? invoice.currency : 'DZD',
      items,
    };
  });

  const payload = {
    version: 1,
    tenantId: input.tenantId,
    batchId: input.batchId,
    requestId: input.requestId,
    baseRevision: input.baseRevision,
    invoices,
  };
  const payloadJson = JSON.stringify(payload);
  const payloadBytes = encoder.encode(payloadJson).byteLength;
  if (payloadBytes > MAX_INVOICE_BATCH_BYTES) fail('invoice_batch_too_large');
  return { payload, payloadJson, payloadBytes, invoiceCount: invoices.length };
}

/** Aggregate all line-level inventory changes once per product, in invoice order. */
export function aggregateInvoiceBatchStockDeltas(invoices, initialStockByProduct) {
  if (!Array.isArray(invoices) || !(initialStockByProduct instanceof Map)) fail('invalid_inventory_batch');
  const running = new Map(initialStockByProduct);
  const deltas = new Map();
  for (const invoice of invoices) {
    if (!invoice || !['sale', 'purchase'].includes(invoice.type) || !Array.isArray(invoice.items)) fail('invalid_inventory_batch');
    for (const item of invoice.items) {
      const stock = running.get(item.productId);
      if (!Number.isSafeInteger(stock) || stock < 0) fail('inventory_product_missing');
      if (!Number.isSafeInteger(item.quantity) || item.quantity < 1) fail('invalid_invoice_batch_line');
      const delta = invoice.type === 'sale' ? -item.quantity : item.quantity;
      const next = stock + delta;
      if (!Number.isSafeInteger(next) || next < 0) fail('stock_conflict');
      running.set(item.productId, next);
      deltas.set(item.productId, (deltas.get(item.productId) || 0) + delta);
    }
  }
  return {
    deltas: [...deltas].filter(([, delta]) => delta !== 0).sort(([a], [b]) => a.localeCompare(b)),
    resultingStock: running,
  };
}
