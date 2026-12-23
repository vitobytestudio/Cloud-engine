import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/u;
const CLOCK_RE = /^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/u;
const CHUNK_STATEMENTS = 120;
const CHUNK_BYTES = 750_000;
const own = (object, key) => Object.hasOwn(object, key);

const sqlText = value => {
  if (typeof value !== 'string' || value.includes('\0')) throw new Error('A text field is invalid; import stopped before producing SQL.');
  return `'${value.replaceAll("'", "''")}'`;
};
const sqlNumber = value => {
  if (!Number.isSafeInteger(value)) throw new Error('A numeric value is outside the supported exact range.');
  return String(value);
};
const isoDateTime = (date, time = '12:00') => {
  if (typeof date !== 'string' || !DAY_RE.test(date)) throw new Error('A business record has an invalid date.');
  if (typeof time !== 'string' || !CLOCK_RE.test(time)) throw new Error('A sale has an invalid time.');
  const normalizedTime = time.length === 5 ? `${time}:00` : time;
  const timestamp = `${date}T${normalizedTime}+01:00`;
  if (!Number.isFinite(Date.parse(timestamp))) throw new Error('A business record timestamp is invalid.');
  return timestamp;
};
const minorUnits = (value, { roundSubCentime = false } = {}) => {
  if (value == null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1_000_000_000) throw new Error('A price is invalid.');
  const minor = Math.round(number * 100);
  if (!Number.isSafeInteger(minor) || (!roundSubCentime && Math.abs(number * 100 - minor) > 1e-7)) {
    throw new Error('A price has sub-centime precision; refusing a lossy transfer.');
  }
  return minor;
};
const boundedString = (value, max, field, { empty = false } = {}) => {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max || value.includes('\0')) {
    throw new Error(`${field} is missing or exceeds Sayyer's supported limit.`);
  }
  return value.trim();
};
const hashId = (value, prefix, index) => `${prefix}_${createHash('sha256').update(String(value)).digest('hex').slice(0, 32)}_${index}`;

function currentAlgiersDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  return `${parts.find(part => part.type === 'year').value}-${parts.find(part => part.type === 'month').value}-${parts.find(part => part.type === 'day').value}`;
}

export function convertQatraState(state, tenantId, { now = new Date() } = {}) {
  if (!state || typeof state !== 'object' || Array.isArray(state)
    || !state.shop || typeof state.shop !== 'object'
    || !Array.isArray(state.products) || !Array.isArray(state.sales) || !Array.isArray(state.purchases)) {
    throw new Error('The Qatra snapshot is missing required store, product, sales, or purchase data.');
  }
  const assertKnownKeys = (value, allowed, label) => {
    if (Object.keys(value).some(key => !allowed.has(key))) throw new Error(`${label} contains fields the standard Sayyer template cannot represent; migration is blocked to prevent silent data loss.`);
  };
  assertKnownKeys(state, new Set(['shop', 'products', 'sales', 'purchases', 'qatraCleanupVersion']), 'Qatra snapshot');
  assertKnownKeys(state.shop, new Set(['name', 'owner', 'ownerContact', 'logo']), 'Qatra shop settings');
  if (typeof tenantId !== 'string' || tenantId.length < 8 || tenantId.length > 64 || tenantId.includes('\0')) {
    throw new Error('The Sayyer merchant account ID is invalid.');
  }
  if (state.shop.logo) throw new Error('Qatra has a shop logo that the standard Sayyer template cannot store; migration is blocked to avoid silently dropping it.');
  const ownerName = typeof state.shop.owner === 'string' && state.shop.owner.trim()
    ? boundedString(state.shop.owner, 120, 'Shop owner name') : '';
  const ownerContact = typeof state.shop.ownerContact === 'string' && state.shop.ownerContact.trim()
    ? boundedString(state.shop.ownerContact, 254, 'Shop owner contact') : '';
  if (ownerContact && [...ownerContact].length < 3) throw new Error('The owner contact field is too short for Sayyer registration.');
  if (state.products.some(product => product?.image)) throw new Error('Qatra has product images that the standard Sayyer template cannot store; migration is blocked to avoid silently dropping them.');
  if (state.products.length > 100 || state.sales.length > 100_000 || state.purchases.length > 100_000) {
    throw new Error('Qatra data exceeds the supported product/history import limits.');
  }

  const sourceProducts = new Map();
  const products = state.products.map((product, index) => {
    if (!product || typeof product !== 'object' || Array.isArray(product)) throw new Error('A product record is invalid.');
    assertKnownKeys(product, new Set(['id', 'sku', 'name', 'detail', 'price', 'wholesalePrice', 'cost', 'icon', 'image']), 'Qatra product');
    const sourceId = String(product.id ?? '');
    if (!sourceId || sourceProducts.has(sourceId)) throw new Error('Product IDs must be present and unique.');
    const id = /^[A-Za-z0-9_-]{1,64}$/u.test(sourceId) ? sourceId : hashId(sourceId, 'qatra_product', index);
    if ([...sourceProducts.values()].includes(id)) throw new Error('Product IDs collide after safe normalization.');
    sourceProducts.set(sourceId, id);
    const name = boundedString(product.name, 120, 'Product name');
    const description = boundedString(typeof product.detail === 'string' ? product.detail : '', 500, 'Product detail', { empty: true });
    const unitRaw = description.split('·').at(-1)?.trim() || 'unit';
    const unitCode = [...unitRaw].length <= 24 ? unitRaw : 'unit';
    const retail = minorUnits(product.price);
    if (retail === null) throw new Error(`Product ${sourceId} has no retail price.`);
    const sku = product.sku == null || product.sku === '' ? null : boundedString(product.sku, 64, 'Product SKU');
    return {
      sourceId, id, sku, name, description, unitCode,
      retail, wholesale: minorUnits(product.wholesalePrice), cost: minorUnits(product.cost),
    };
  });
  const skuValues = products.map(product => product.sku).filter(Boolean);
  if (new Set(skuValues).size !== skuValues.length) throw new Error('Qatra contains duplicate product SKUs that Sayyer cannot import losslessly.');
  const productBySourceId = new Map(products.map(product => [product.sourceId, product]));
  const purchases = state.purchases.map((purchase, index) => {
    if (!purchase || typeof purchase !== 'object' || !Array.isArray(purchase.items) || !purchase.items.length) throw new Error('A purchase record is empty or invalid.');
    assertKnownKeys(purchase, new Set(['id', 'date', 'name', 'items']), 'Qatra purchase');
    const id = String(purchase.id ?? '');
    const occurredAt = isoDateTime(purchase.date);
    const supplier = boundedString(purchase.name || 'مورد غير محدد', 160, 'Purchase supplier');
    const items = purchase.items.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('A purchase line is invalid.');
      assertKnownKeys(item, new Set(['productId', 'name', 'qty', 'unitCost']), 'Qatra purchase line');
      const product = productBySourceId.get(String(item.productId ?? ''));
      const quantity = Number(item?.qty);
      const unitCost = minorUnits(item?.unitCost);
      if (!product || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000 || unitCost === null) {
        throw new Error(`Purchase ${id || index + 1} contains an invalid product, quantity, or cost.`);
      }
      return { product, quantity, unitCost, name: boundedString(item.name || product.name, 120, 'Purchase item name') };
    });
    const sourceInvoiceId = id || `purchase-${index}`;
    const databaseId = /^[A-Za-z0-9_-]{1,128}$/u.test(sourceInvoiceId) ? sourceInvoiceId : hashId(sourceInvoiceId, 'qatra_purchase', index);
    return { id: sourceInvoiceId, databaseId, occurredAt, supplier, items };
  });
  const purchaseHistoryByProduct = new Map(products.map(product => [product.sourceId, []]));
  for (const purchase of purchases) {
    const date = purchase.occurredAt.slice(0, 10);
    for (const item of purchase.items) purchaseHistoryByProduct.get(item.product.sourceId).push({ date, quantity: item.quantity, unitCost: item.unitCost });
  }
  for (const history of purchaseHistoryByProduct.values()) history.sort((a, b) => a.date.localeCompare(b.date));

  let roundedHistoricalCosts = 0;
  const sales = state.sales.map((sale, index) => {
    if (!sale || typeof sale !== 'object' || !Array.isArray(sale.items) || !sale.items.length) throw new Error('A sale record is empty or invalid.');
    assertKnownKeys(sale, new Set(['id', 'date', 'time', 'customerType', 'items']), 'Qatra sale');
    const id = String(sale.id ?? '');
    const occurredAt = isoDateTime(sale.date, sale.time || '12:00');
    const customerType = sale.customerType === 'wholesale' ? 'wholesale' : sale.customerType === 'retail' || !sale.customerType ? 'retail' : null;
    if (!customerType) throw new Error(`Sale ${id || index + 1} has an unsupported customer type.`);
    const items = sale.items.map(item => {
      if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('A sale line is invalid.');
      assertKnownKeys(item, new Set(['id', 'name', 'qty', 'price', 'cost', 'costSource']), 'Qatra sale line');
      const product = productBySourceId.get(String(item.id ?? ''));
      const quantity = Number(item?.qty);
      const unitPrice = minorUnits(item?.price);
      if (!product || !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100_000 || unitPrice === null) {
        throw new Error(`Sale ${id || index + 1} contains an invalid product, quantity, or price.`);
      }
      const history = purchaseHistoryByProduct.get(product.sourceId).filter(entry => entry.date <= sale.date);
      let unitCost = minorUnits(item.cost, { roundSubCentime: true });
      if (unitCost !== null && Math.abs(Number(item.cost) * 100 - unitCost) > 1e-7) roundedHistoricalCosts += 1;
      if (unitCost === null && history.length) {
        const totalQuantity = history.reduce((sum, entry) => sum + entry.quantity, 0);
        const weighted = history.reduce((sum, entry) => sum + entry.quantity * entry.unitCost, 0) / totalQuantity;
        unitCost = Math.round(weighted);
        if (Math.abs(weighted - unitCost) > 1e-7) roundedHistoricalCosts += 1;
      }
      if (unitCost === null && !purchaseHistoryByProduct.get(product.sourceId).length) unitCost = product.cost;
      return { product, quantity, unitPrice, unitCost, name: boundedString(item.name || product.name, 120, 'Sale item name') };
    });
    const sourceInvoiceId = id || `sale-${index}`;
    const databaseId = /^[A-Za-z0-9_-]{1,128}$/u.test(sourceInvoiceId) ? sourceInvoiceId : hashId(sourceInvoiceId, 'qatra_sale', index);
    return { id: sourceInvoiceId, databaseId, occurredAt, customerType, items };
  });

  const today = currentAlgiersDate(now);
  const stockByProduct = new Map();
  for (const product of products) {
    const productPurchases = purchases.filter(purchase => purchase.items.some(item => item.product.id === product.id)
      && purchase.occurredAt.slice(0, 10) <= today);
    if (!productPurchases.length) { stockByProduct.set(product.id, 0); continue; }
    const firstPurchaseDate = productPurchases.map(purchase => purchase.occurredAt.slice(0, 10)).sort()[0];
    const bought = productPurchases.flatMap(purchase => purchase.items.filter(item => item.product.id === product.id))
      .reduce((sum, item) => sum + item.quantity, 0);
    const sold = sales.filter(sale => sale.occurredAt.slice(0, 10) >= firstPurchaseDate && sale.occurredAt.slice(0, 10) <= today)
      .flatMap(sale => sale.items.filter(item => item.product.id === product.id)).reduce((sum, item) => sum + item.quantity, 0);
    stockByProduct.set(product.id, bought - sold);
  }

  const statements = [];
  const add = sql => statements.push(sql);
  const tenant = sqlText(tenantId);
  for (const product of products) {
    add(`INSERT OR IGNORE INTO products (tenant_id, product_id, sku, name, description, unit_code, currency, retail_price_minor, wholesale_price_minor, cost_price_minor, stock_on_hand, active) VALUES (${tenant}, ${sqlText(product.id)}, ${product.sku === null ? 'NULL' : sqlText(product.sku)}, ${sqlText(product.name)}, ${sqlText(product.description)}, ${sqlText(product.unitCode)}, 'DZD', ${sqlNumber(product.retail)}, ${product.wholesale === null ? 'NULL' : sqlNumber(product.wholesale)}, ${product.cost === null ? 'NULL' : sqlNumber(product.cost)}, 0, 1);`);
  }
  const saleIds = new Set();
  for (const [index, sale] of sales.entries()) {
    const saleId = sale.databaseId;
    if (saleIds.has(saleId)) throw new Error('Duplicate sale IDs prevent a lossless import.');
    saleIds.add(saleId);
    const idem = hashId(`sale:${sale.id}:${index}`, 'qatra', index);
    add(`INSERT OR IGNORE INTO sales (tenant_id, sale_id, status, customer_type, currency, occurred_at, idempotency_key) VALUES (${tenant}, ${sqlText(saleId)}, 'completed', ${sqlText(sale.customerType)}, 'DZD', ${sqlText(sale.occurredAt)}, ${sqlText(idem)});`);
    for (const [line, item] of sale.items.entries()) {
      add(`INSERT OR IGNORE INTO sale_items (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor, unit_cost_minor) VALUES (${tenant}, ${sqlText(saleId)}, ${sqlNumber(line)}, ${sqlText(item.product.id)}, ${sqlText(item.name)}, ${sqlNumber(item.quantity)}, ${sqlNumber(item.unitPrice)}, ${item.unitCost === null ? 'NULL' : sqlNumber(item.unitCost)});`);
      add(`INSERT OR IGNORE INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, occurred_at) VALUES (${tenant}, ${sqlText(hashId(`${saleId}:${line}`, 'qatra_sale_move', index))}, ${sqlText(item.product.id)}, ${sqlNumber(-item.quantity)}, 'sale', ${sqlText(saleId)}, ${sqlText(sale.occurredAt)});`);
    }
  }
  const purchaseIds = new Set();
  for (const [index, purchase] of purchases.entries()) {
    const purchaseId = purchase.databaseId;
    if (purchaseIds.has(purchaseId)) throw new Error('Duplicate purchase IDs prevent a lossless import.');
    purchaseIds.add(purchaseId);
    const idem = hashId(`purchase:${purchase.id}:${index}`, 'qatra', index);
    add(`INSERT OR IGNORE INTO purchases (tenant_id, purchase_id, supplier_name, status, currency, occurred_at, idempotency_key) VALUES (${tenant}, ${sqlText(purchaseId)}, ${sqlText(purchase.supplier)}, 'received', 'DZD', ${sqlText(purchase.occurredAt)}, ${sqlText(idem)});`);
    for (const [line, item] of purchase.items.entries()) {
      add(`INSERT OR IGNORE INTO purchase_items (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor) VALUES (${tenant}, ${sqlText(purchaseId)}, ${sqlNumber(line)}, ${sqlText(item.product.id)}, ${sqlText(item.name)}, ${sqlNumber(item.quantity)}, ${sqlNumber(item.unitCost)});`);
      add(`INSERT OR IGNORE INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, occurred_at) VALUES (${tenant}, ${sqlText(hashId(`${purchaseId}:${line}`, 'qatra_purchase_move', index))}, ${sqlText(item.product.id)}, ${sqlNumber(item.quantity)}, 'purchase', ${sqlText(purchaseId)}, ${sqlText(purchase.occurredAt)});`);
    }
  }
  for (const product of products) {
    add(`UPDATE products SET stock_on_hand = ${sqlNumber(stockByProduct.get(product.id))} WHERE tenant_id = ${tenant} AND product_id = ${sqlText(product.id)};`);
  }
  add(`UPDATE tenant_state SET revision = revision + 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE tenant_id = ${tenant};`);

  const groups = [];
  let group = [], groupBytes = 0;
  for (const statement of statements) {
    const bytes = Buffer.byteLength(statement, 'utf8');
    if (group.length && (group.length >= CHUNK_STATEMENTS || groupBytes + bytes > CHUNK_BYTES)) {
      groups.push(group); group = []; groupBytes = 0;
    }
    group.push(statement); groupBytes += bytes;
  }
  if (group.length) groups.push(group);
  const salesTotalMinor = sales.reduce((sum, sale) => sum + sale.items.reduce((subtotal, item) => subtotal + item.quantity * item.unitPrice, 0), 0);
  const purchasesTotalMinor = purchases.reduce((sum, purchase) => sum + purchase.items.reduce((subtotal, item) => subtotal + item.quantity * item.unitCost, 0), 0);
  const saleRows = sales.flatMap(sale => sale.items.map((item, line) => [sale.databaseId, sale.customerType, sale.occurredAt, line,
    item.product.id, item.name, item.quantity, item.unitPrice, item.unitCost])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[3] - b[3]);
  const purchaseRows = purchases.flatMap(purchase => purchase.items.map((item, line) => [purchase.databaseId, purchase.supplier, purchase.occurredAt, line,
    item.product.id, item.name, item.quantity, item.unitCost])).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0) || a[3] - b[3]);
  const productRows = products.map(product => [product.id, product.sku, product.name, product.description, product.unitCode, 'DZD',
    product.retail, product.wholesale, product.cost, stockByProduct.get(product.id), 1]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const rowsHash = rows => createHash('sha256').update(JSON.stringify(rows)).digest('hex');
  const manifest = {
    format: 'sayyer-qatra-tenant-import-v1',
    sourceStateSha256: createHash('sha256').update(JSON.stringify(state)).digest('hex'),
    tenantId,
    storeName: boundedString(state.shop.name, 100, 'Shop name'),
    counts: { products: products.length, sales: sales.length, purchases: purchases.length,
      saleItems: sales.reduce((sum, sale) => sum + sale.items.length, 0),
      purchaseItems: purchases.reduce((sum, purchase) => sum + purchase.items.length, 0),
      inventoryMovements: sales.reduce((sum, sale) => sum + sale.items.length, 0) + purchases.reduce((sum, purchase) => sum + purchase.items.length, 0) },
    totalsMinor: { sales: salesTotalMinor, purchases: purchasesTotalMinor },
    precision: { roundedHistoricalSaleCostsToNearestCentime: roundedHistoricalCosts },
    rowHashes: { products: rowsHash(productRows), sales: rowsHash(saleRows), purchases: rowsHash(purchaseRows) },
    products: productRows,
    statementCount: statements.length,
    sqlChunkCount: groups.length,
  };
  return { groups, manifest };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const inputPath = process.env.QATRA_STATE_FILE;
  const tenantId = process.env.QATRA_TENANT_ID;
  const outputDirectory = process.env.QATRA_IMPORT_DIR;
  if (!inputPath || !tenantId || !outputDirectory) throw new Error('Set QATRA_STATE_FILE, QATRA_TENANT_ID, and QATRA_IMPORT_DIR; values remain in the runner environment.');
  const state = JSON.parse(await readFile(inputPath, 'utf8'));
  const { groups, manifest } = convertQatraState(state, tenantId);
  await mkdir(outputDirectory, { recursive: true, mode: 0o700 });
  for (const [index, statements] of groups.entries()) {
    await writeFile(path.join(outputDirectory, `${String(index + 1).padStart(5, '0')}.sql`), `${statements.join('\n')}\n`, { mode: 0o600 });
  }
  await writeFile(path.join(outputDirectory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, { mode: 0o600 });
  console.log(`Prepared ${manifest.counts.products} products, ${manifest.counts.sales} sales, and ${manifest.counts.purchases} purchases in ${groups.length} SQL chunks; source snapshot hash recorded.`);
}
