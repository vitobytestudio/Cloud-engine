const quote = value => `'${String(value).replaceAll("'", "''")}'`;

/** Construct the compact batch SQL used by the disposable managed-D1 probe. */
export function buildInvoiceBatchProbeSql({ tenantId, batchNo, baseRevision }) {
  const invoices = [], deltas = new Map();
  const batchId = `capacity-batch-${String(batchNo).padStart(6, '0')}`;
  const requestId = `capacity-request-${String(batchNo).padStart(6, '0')}`;
  for (let invoiceIndex = 0; invoiceIndex < 20; invoiceIndex += 1) {
    const invoiceNo = (batchNo - 1) * 20 + invoiceIndex + 1;
    const type = invoiceIndex % 2 === 0 ? 'sale' : 'purchase';
    const items = [];
    for (let line = 0; line < 3; line += 1) {
      const productNumber = ((invoiceIndex * 3 + line) % 32) + 1;
      const productId = `product-${String(productNumber).padStart(2, '0')}`;
      const delta = type === 'sale' ? -1 : 1;
      deltas.set(productId, (deltas.get(productId) || 0) + delta);
      items.push({ productId, productNameSnapshot: `Synthetic product ${productNumber}`, quantity: 1,
        unitPriceMinor: type === 'sale' ? 1000 : 500, unitCostMinor: 500 });
    }
    invoices.push({ invoiceId: `capacity-invoice-${String(invoiceNo).padStart(7, '0')}`, type,
      customerType: type === 'sale' ? 'retail' : null, occurredAt: '2026-11-29T12:00:00.000Z',
      createdBy: 'capacity-probe', supplierName: type === 'purchase' ? 'Synthetic supplier' : null,
      currency: 'DZD', items });
  }
  const payload = { version: 1, tenantId, batchId, requestId, baseRevision, invoices };
  const payloadJson = JSON.stringify(payload);
  const products = [...deltas.keys()].sort();
  if (products.length !== 32 || Buffer.byteLength(payloadJson, 'utf8') > 1_000_000) {
    throw new Error('Synthetic batch did not meet the intended product/payload bounds.');
  }
  const productIdsJson = JSON.stringify(products);
  const deltasJson = JSON.stringify(products.map(productId => ({ productId, delta: deltas.get(productId) || 0 })));
  const productsToWrite = products.filter(productId => (deltas.get(productId) || 0) !== 0);
  const productsToWriteJson = JSON.stringify(productsToWrite);
  const writeDeltasJson = JSON.stringify(productsToWrite.map(productId => ({ productId, delta: deltas.get(productId) || 0 })));
  const writeToken = `capacity-write-${String(batchNo).padStart(8, '0')}`;
  const guard = `AND (SELECT COUNT(*) FROM products WHERE tenant_id = ${quote(tenantId)} AND active = 1
      AND product_id IN (SELECT value FROM json_each(${quote(productIdsJson)}))) = ${products.length}
    AND NOT EXISTS (SELECT 1 FROM json_each(${quote(deltasJson)}) d JOIN products p
      ON p.tenant_id = ${quote(tenantId)} AND p.product_id = json_extract(d.value, '$.productId')
      WHERE p.stock_on_hand + CAST(json_extract(d.value, '$.delta') AS INTEGER) < 0)`;
  const statements = [
    `UPDATE tenant_state SET revision = ${baseRevision + 1}, batch_write_token = ${quote(writeToken)},
        updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ${quote(tenantId)} AND revision = ${baseRevision} ${guard}`,
    `UPDATE products SET stock_on_hand = stock_on_hand + COALESCE((
        SELECT CAST(json_extract(delta.value, '$.delta') AS INTEGER) FROM json_each(${quote(writeDeltasJson)}) delta
        WHERE json_extract(delta.value, '$.productId') = products.product_id
      ), 0),
      cost_price_minor = COALESCE((SELECT CAST(json_extract(item.value, '$.unitCostMinor') AS INTEGER)
        FROM json_each(${quote(payloadJson)}, '$.invoices') inv, json_each(inv.value, '$.items') item
        WHERE json_extract(inv.value, '$.type') = 'purchase'
          AND json_extract(item.value, '$.productId') = products.product_id
        ORDER BY CAST(inv.key AS INTEGER) DESC LIMIT 1), cost_price_minor),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ${quote(tenantId)} AND product_id IN (SELECT value FROM json_each(${quote(productsToWriteJson)}))
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ${quote(tenantId)} AND batch_write_token = ${quote(writeToken)})`,
    `INSERT INTO tenant_invoice_batches
      (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
      SELECT ${quote(tenantId)}, ${quote(batchId)}, ${quote(requestId)}, ${quote(String(batchNo).padStart(64, '0'))},
        ${baseRevision}, ${invoices.length}, ${quote(payloadJson)}, ${Buffer.byteLength(payloadJson, 'utf8')}
      WHERE EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ${quote(tenantId)} AND batch_write_token = ${quote(writeToken)})`,
  ];
  return { sql: `${statements.join(';')}\n`, invoiceCount: invoices.length, saleCount: 10, purchaseCount: 10,
    lineCount: 60, distinctProductCount: products.length, productRowsUpdated: productsToWrite.length,
    noOpProductRowsSkipped: products.length - productsToWrite.length,
    payloadBytes: Buffer.byteLength(payloadJson, 'utf8') };
}
