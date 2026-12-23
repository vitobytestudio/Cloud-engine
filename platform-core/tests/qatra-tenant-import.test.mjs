import assert from 'node:assert/strict';
import test from 'node:test';
import { convertQatraState } from '../scripts/prepare-qatra-tenant-import.mjs';

const fixture = () => ({
  shop: { name: 'قطرة اختبار', owner: 'مالك', logo: '' },
  products: [
    { id: 'water-small', sku: 'WS-01', name: 'ماء صغير', detail: '0.5 لتر · حزمة', price: 25.5, wholesalePrice: 22, cost: 10, icon: '◉', image: '' },
  ],
  purchases: [{ id: 'purchase-0001', date: '2026-11-01', name: 'المورد الأول', items: [
    { productId: 'water-small', name: 'ماء صغير', qty: 5, unitCost: 8.25 },
  ] }],
  sales: [{ id: 'sale-000001', date: '2026-11-02', time: '10:30', customerType: 'wholesale', items: [
    { id: 'water-small', name: 'ماء صغير', qty: 7, price: 22, cost: 8.25, costSource: 'purchase' },
  ] }],
  qatraCleanupVersion: 6,
});
const tenant = '00000000-0000-4000-8000-000000000001';

test('normalizes the full Qatra history into Sayyer tenant D1 rows and preserves negative stock', () => {
  const { groups, manifest } = convertQatraState(fixture(), tenant, { now: new Date('2026-11-29T12:00:00Z') });
  assert.equal(manifest.storeName, 'قطرة اختبار');
  assert.deepEqual(manifest.counts, { products: 1, sales: 1, purchases: 1, saleItems: 1, purchaseItems: 1, inventoryMovements: 2 });
  assert.equal(manifest.totalsMinor.sales, 15400);
  assert.equal(manifest.totalsMinor.purchases, 4125);
  assert.equal(manifest.products[0][1], 'WS-01');
  assert.equal(manifest.products[0][6], 2550);
  assert.equal(manifest.products[0][7], 2200);
  assert.equal(manifest.products[0][9], -2);
  const sql = groups.flat().join('\n');
  assert.match(sql, /INSERT OR IGNORE INTO sales/);
  assert.match(sql, /INSERT OR IGNORE INTO purchases/);
  assert.match(sql, /unit_cost_minor\) VALUES/);
  assert.match(sql, /SET stock_on_hand = -2/);
  assert.match(sql, /'wholesale'/);
});

test('refuses lossy unsupported assets or unknown business fields', () => {
  const logo = fixture(); logo.shop.logo = 'data:image/png;base64,AAAA';
  assert.throws(() => convertQatraState(logo, tenant), /logo.*cannot store/u);
  const image = fixture(); image.products[0].image = 'data:image/png;base64,AAAA';
  assert.throws(() => convertQatraState(image, tenant), /product images.*cannot store/u);
  const custom = fixture(); custom.sales[0].discount = 2;
  assert.throws(() => convertQatraState(custom, tenant), /cannot represent/u);
});

test('refuses invalid IDs, non-centime prices, negative quantities, and malformed dates', () => {
  const subCentime = fixture(); subCentime.products[0].price = 25.501;
  assert.throws(() => convertQatraState(subCentime, tenant), /sub-centime/u);
  const badQuantity = fixture(); badQuantity.sales[0].items[0].qty = 0;
  assert.throws(() => convertQatraState(badQuantity, tenant), /invalid product, quantity, or price/u);
  const badDate = fixture(); badDate.purchases[0].date = 'yesterday';
  assert.throws(() => convertQatraState(badDate, tenant), /invalid date/u);
});

test('rounds only historical average sale costs to centimes and reports the precision adjustment', () => {
  const state = fixture(); state.sales[0].items[0].cost = 8.255;
  const { manifest } = convertQatraState(state, tenant);
  assert.equal(manifest.precision.roundedHistoricalSaleCostsToNearestCentime, 1);
});

test('escapes SQL quotes and creates deterministic hashes', () => {
  const state = fixture(); state.products[0].name = "O'Brien water";
  const first = convertQatraState(state, tenant);
  const second = convertQatraState(state, tenant);
  assert.equal(first.manifest.rowHashes.sales, second.manifest.rowHashes.sales);
  assert.ok(first.groups.flat().join('\n').includes("O''Brien water"));
});
