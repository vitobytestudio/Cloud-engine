import assert from 'node:assert/strict';
import test from 'node:test';
import {
  aggregateInvoiceBatchStockDeltas,
  MAX_DISTINCT_PRODUCTS_PER_BATCH,
  MAX_INVOICES_PER_BATCH,
  packTenantInvoiceBatch,
} from '../database/invoice-batch.js';

const tenantId = 'tenant-alpha-0001';
const requestId = 'request-invoice-batch-0001';
const line = (productId, quantity = 1) => ({
  productId,
  productNameSnapshot: `Product ${productId}`,
  quantity,
  unitPriceMinor: 1250,
  unitCostMinor: 700,
});
const sale = (invoiceId, items = [line('product-01')]) => ({
  invoiceId,
  type: 'sale',
  occurredAt: '2026-11-29T12:00:00.000Z',
  createdBy: 'merchant-user-01',
  items,
});

test('packs multiple invoices into one stable, bounded JSON row payload', () => {
  const packed = packTenantInvoiceBatch({
    tenantId,
    batchId: 'batch-000000000001',
    requestId,
    baseRevision: 7,
    invoices: [sale('sale-00000001'), sale('sale-00000002', [line('product-02', 3)])],
  });
  assert.equal(packed.invoiceCount, 2);
  assert.equal(packed.payloadBytes, new TextEncoder().encode(packed.payloadJson).byteLength);
  assert.deepEqual(JSON.parse(packed.payloadJson), packed.payload);
  assert.equal(packed.payload.version, 1);
  assert.equal(packed.payload.invoices[1].items[0].productNameSnapshot, 'Product product-02');
});

test('rejects oversized batches, duplicate invoice IDs, and invalid lines', () => {
  const base = {
    tenantId, batchId: 'batch-000000000001', requestId, baseRevision: 0,
    invoices: [sale('sale-00000001')],
  };
  assert.throws(() => packTenantInvoiceBatch({ ...base, invoices: [] }), /invalid_invoice_batch/);
  const maximumBatch = packTenantInvoiceBatch({ ...base, invoices: Array.from({ length: MAX_INVOICES_PER_BATCH }, (_, i) => sale(`sale-${String(i).padStart(8, '0')}`)) });
  assert.equal(maximumBatch.invoiceCount, MAX_INVOICES_PER_BATCH);
  assert.throws(() => packTenantInvoiceBatch({ ...base, invoices: Array.from({ length: MAX_INVOICES_PER_BATCH + 1 }, (_, i) => sale(`sale-${String(i).padStart(8, '0')}`)) }), /invalid_invoice_batch/);
  assert.throws(() => packTenantInvoiceBatch({ ...base, invoices: Array.from({ length: MAX_DISTINCT_PRODUCTS_PER_BATCH + 1 }, (_, i) => sale(`sale-${String(i).padStart(8, '0')}`, [line(`product-${String(i).padStart(3, '0')}`)])) }), /invoice_batch_too_many_products/);
  assert.throws(() => packTenantInvoiceBatch({ ...base, invoices: [sale('sale-00000001'), sale('sale-00000001')] }), /invalid_invoice_batch_record/);
  assert.throws(() => packTenantInvoiceBatch({ ...base, invoices: [sale('sale-00000001', [line('product-01', 0)])] }), /invalid_invoice_batch_line/);
  assert.throws(() => packTenantInvoiceBatch({ ...base, batchId: 'bad id' }), /invalid_invoice_batch/);
});

test('aggregates repeated product movements and validates sales in chronological batch order', () => {
  const invoices = [
    sale('sale-00000001', [line('product-01', 2), line('product-02', 1)]),
    { invoiceId: 'purchase-00000001', type: 'purchase', items: [line('product-01', 4)] },
    sale('sale-00000002', [line('product-01', 3)]),
  ];
  const result = aggregateInvoiceBatchStockDeltas(invoices, new Map([
    ['product-01', 3], ['product-02', 5],
  ]));
  assert.deepEqual(result.deltas, [['product-01', -1], ['product-02', -1]]);
  assert.equal(result.resultingStock.get('product-01'), 2);
  assert.equal(result.resultingStock.get('product-02'), 4);
  assert.throws(() => aggregateInvoiceBatchStockDeltas([
    sale('sale-00000001', [line('product-01', 4)]),
  ], new Map([['product-01', 3]])), /stock_conflict/);
});
