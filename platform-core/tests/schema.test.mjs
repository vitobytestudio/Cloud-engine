import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';

const controlSql = await readFile(new URL('../database/control-plane.sql', import.meta.url), 'utf8');
const tenantSql = await readFile(new URL('../database/tenant-shard.sql', import.meta.url), 'utf8');
const controlMigration = await readFile(new URL('../database/control-plane-migrations/0001_initial.sql', import.meta.url), 'utf8');
const controlMigration2 = await readFile(new URL('../database/control-plane-migrations/0002_totp_replay_protection.sql', import.meta.url), 'utf8');
const controlMigration3 = await readFile(new URL('../database/control-plane-migrations/0003_merchant_accounts.sql', import.meta.url), 'utf8');
const controlMigration4 = await readFile(new URL('../database/control-plane-migrations/0004_ai_model_health.sql', import.meta.url), 'utf8');
const controlMigration5 = await readFile(new URL('../database/control-plane-migrations/0005_merchant_ai_daily_usage.sql', import.meta.url), 'utf8');
const controlMigration6 = await readFile(new URL('../database/control-plane-migrations/0006_merchant_store_theme.sql', import.meta.url), 'utf8');
const controlMigration7 = await readFile(new URL('../database/control-plane-migrations/0007_data_shard_backend.sql', import.meta.url), 'utf8');
const controlMigration8 = await readFile(new URL('../database/control-plane-migrations/0008_d1_shard_binding.sql', import.meta.url), 'utf8');
const controlMigration9 = await readFile(new URL('../database/control-plane-migrations/0009_d1_write_budget.sql', import.meta.url), 'utf8');
const tenantMigration = await readFile(new URL('../database/tenant-shard-migrations/0001_initial.sql', import.meta.url), 'utf8');
const tenantMigration2 = await readFile(new URL('../database/tenant-shard-migrations/0002_invoice_batch_storage.sql', import.meta.url), 'utf8');
const tenantMigration3 = await readFile(new URL('../database/tenant-shard-migrations/0003_invoice_batch_returns.sql', import.meta.url), 'utf8');
const tenantMigration4 = await readFile(new URL('../database/tenant-shard-migrations/0004_batch_write_fence_on_tenant_state.sql', import.meta.url), 'utf8');
const tenantMigration5 = await readFile(new URL('../database/tenant-shard-migrations/0005_remove_unused_void_time_index.sql', import.meta.url), 'utf8');
const tenantMigration6 = await readFile(new URL('../database/tenant-shard-migrations/0006_merchant_action_idempotency.sql', import.meta.url), 'utf8');
const tenantMigration7 = await readFile(new URL('../database/tenant-shard-migrations/0007_annual_invoice_numbers.sql', import.meta.url), 'utf8');
const tenantMigration8 = await readFile(new URL('../database/tenant-shard-migrations/0008_debt_tracking.sql', import.meta.url), 'utf8');
const tenantMigration9 = await readFile(new URL('../database/tenant-shard-migrations/0009_debt_voids.sql', import.meta.url), 'utf8');
const control = new DatabaseSync(':memory:');
const data = new DatabaseSync(':memory:');
const tenantSnapshot = new DatabaseSync(':memory:');
const legacyTenant = new DatabaseSync(':memory:');
const migratedControl = new DatabaseSync(':memory:');
control.exec('PRAGMA foreign_keys = ON');
data.exec('PRAGMA foreign_keys = ON');
tenantSnapshot.exec('PRAGMA foreign_keys = ON');
legacyTenant.exec('PRAGMA foreign_keys = ON');
migratedControl.exec('PRAGMA foreign_keys = ON');
control.exec(controlSql);
migratedControl.exec(controlMigration);
migratedControl.exec(controlMigration2);
migratedControl.exec(controlMigration3);
migratedControl.exec(controlMigration4);
migratedControl.exec(controlMigration5);
migratedControl.exec(controlMigration6);
migratedControl.prepare('INSERT INTO data_shards (shard_key, state) VALUES (?, ?)').run('legacy-shard', 'ready');
migratedControl.exec(controlMigration7);
migratedControl.exec(controlMigration8);
migratedControl.exec(controlMigration9);
data.exec(tenantMigration);
data.exec(tenantMigration2);
data.exec(tenantMigration3);
data.exec(tenantMigration4);
data.exec(tenantMigration5);
data.exec(tenantMigration6);
data.exec(tenantMigration7);
data.exec(tenantMigration8);
data.exec(tenantMigration9);
tenantSnapshot.exec(tenantSql);
legacyTenant.exec(tenantMigration);
legacyTenant.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)').run('legacy-tenant-0001');
legacyTenant.prepare(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, stock_on_hand) VALUES (?, ?, ?, ?, ?)`)
  .run('legacy-tenant-0001', 'legacy-product-01', 'Legacy product', 100, 9);
legacyTenant.prepare(`INSERT INTO sales (tenant_id, sale_id, occurred_at, idempotency_key) VALUES (?, ?, ?, ?)`)
  .run('legacy-tenant-0001', 'legacy-sale-0001', '2026-11-29T12:00:00.000Z', 'legacy-request-00000001');
legacyTenant.exec(tenantMigration2);
legacyTenant.exec(tenantMigration2);
legacyTenant.exec(tenantMigration3);
legacyTenant.exec(tenantMigration3);
legacyTenant.exec(tenantMigration4);
legacyTenant.exec(tenantMigration5);
legacyTenant.exec(tenantMigration6);
const historicalBatch = JSON.stringify({ version: 1, tenantId: 'legacy-tenant-0001', invoices: [
  { invoiceId: 'legacy-batch-sale-0001', type: 'sale', occurredAt: '2026-11-28T12:00:00.000Z' },
] });
legacyTenant.prepare(`INSERT INTO tenant_invoice_batches
  (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
  VALUES (?, ?, ?, ?, 0, 1, ?, ?)`).run('legacy-tenant-0001', 'legacy-batch-0001', 'legacy-request-batch-0001', 'b'.repeat(64), historicalBatch, Buffer.byteLength(historicalBatch));
legacyTenant.exec(tenantMigration7);
legacyTenant.exec(tenantMigration8);
legacyTenant.exec(tenantMigration9);

assert.deepEqual(control.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version),
  ['control-plane-0001', 'control-plane-0002', 'control-plane-0003', 'control-plane-0004', 'control-plane-0005', 'control-plane-0006', 'control-plane-0007', 'control-plane-0008', 'control-plane-0009']);
assert.deepEqual(migratedControl.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map((row) => row.version),
  ['control-plane-0001', 'control-plane-0002', 'control-plane-0003', 'control-plane-0004', 'control-plane-0005', 'control-plane-0006', 'control-plane-0007', 'control-plane-0008', 'control-plane-0009']);
assert.deepEqual(data.prepare('SELECT version FROM schema_migrations ORDER BY version').all().map(row => row.version),
  ['tenant-shard-0001', 'tenant-shard-0002', 'tenant-shard-0003', 'tenant-shard-0004', 'tenant-shard-0005', 'tenant-shard-0006', 'tenant-shard-0007', 'tenant-shard-0008', 'tenant-shard-0009']);
assert.deepEqual(
  data.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != 'tenant_state' ORDER BY type, name").all(),
  tenantSnapshot.prepare("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name != 'tenant_state' ORDER BY type, name").all(),
  'the tenant schema snapshot matches the full versioned migration chain except for the migrated tenant_state declaration order',
);
assert.deepEqual(
  data.prepare('PRAGMA table_info(tenant_state)').all().map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk })).sort((a, b) => a.name.localeCompare(b.name)),
  tenantSnapshot.prepare('PRAGMA table_info(tenant_state)').all().map(({ name, type, notnull, dflt_value, pk }) => ({ name, type, notnull, dflt_value, pk })).sort((a, b) => a.name.localeCompare(b.name)),
  'the tenant_state migration preserves the final column contract',
);
assert.equal(legacyTenant.prepare('SELECT COUNT(*) AS n FROM sales WHERE tenant_id = ?').get('legacy-tenant-0001').n, 1,
  'the invoice-batch migration preserves legacy sales');
assert.equal(legacyTenant.prepare('SELECT stock_on_hand FROM products WHERE tenant_id = ? AND product_id = ?').get('legacy-tenant-0001', 'legacy-product-01').stock_on_hand, 9,
  'the invoice-batch migration preserves legacy product stock');
assert.equal(legacyTenant.prepare('SELECT COUNT(*) AS n FROM tenant_invoice_batches').get().n, 1,
  'the additive migration preserves the original compact invoice batch');
assert.equal(legacyTenant.prepare('SELECT invoice_number FROM tenant_invoice_numbers WHERE tenant_id = ? AND invoice_id = ?')
  .get('legacy-tenant-0001', 'legacy-batch-sale-0001').invoice_number, '001/2026',
  'the numbering migration assigns numbers to historical invoices in compact JSON batches');
assert.equal(legacyTenant.prepare('SELECT invoice_number FROM tenant_invoice_numbers WHERE tenant_id = ? AND invoice_id = ?')
  .get('legacy-tenant-0001', 'legacy-sale-0001').invoice_number, '002/2026',
  'historical relational invoices share the same date-ordered annual sequence');
assert.equal(control.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get().n, 15, 'control-plane creates the expected fifteen tables');
assert.deepEqual(
  migratedControl.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all(),
  control.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all(),
  'the versioned control-plane migrations produce the current schema snapshot',
);
assert.equal(migratedControl.prepare("SELECT dflt_value FROM pragma_table_info('stores') WHERE name = 'theme'").get().dflt_value, "'orange'");
assert.equal(migratedControl.prepare("SELECT dflt_value FROM pragma_table_info('data_shards') WHERE name = 'backend'").get().dflt_value, "'d1'");
assert.equal(migratedControl.prepare('SELECT backend FROM data_shards WHERE shard_key = ?').get('legacy-shard').backend, 'd1', 'existing shards stay on D1 after migration');
assert.equal(migratedControl.prepare('SELECT binding_name FROM data_shards WHERE shard_key = ?').get('legacy-shard').binding_name, 'TENANT_DATA_DB', 'existing D1 shard assignments keep the primary binding');
assert.equal(migratedControl.prepare('PRAGMA foreign_key_check').all().length, 0);
assert.equal(data.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").get().n, 19, 'tenant shard creates the expected nineteen tables');
assert.equal(control.prepare('SELECT role FROM admin_accounts WHERE admin_id = ?').get('platform-owner').role, 'owner');
control.prepare('INSERT INTO data_shards (shard_key, state) VALUES (?, ?)').run('tenant-shard-01', 'ready');
control.prepare('INSERT INTO data_shards (shard_key, state, backend) VALUES (?, ?, ?)').run('postgres-shard-01', 'ready', 'postgres');
assert.equal(control.prepare('SELECT backend FROM data_shards WHERE shard_key = ?').get('tenant-shard-01').backend, 'd1');
assert.equal(control.prepare('SELECT backend FROM data_shards WHERE shard_key = ?').get('postgres-shard-01').backend, 'postgres');
for (const [storeId, slug] of [['tenant_alpha_0001', 'alpha-market'], ['tenant_bravo_0002', 'bravo-market']]) {
  control.prepare(`INSERT INTO stores (
    store_id, slug, display_name, status, trial_started_at, trial_ends_at, created_by_admin_id
  ) VALUES (?, ?, ?, 'trial', '2026-11-29T00:00:00.000Z', '2026-12-06T00:00:00.000Z', 'platform-owner')`)
    .run(storeId, slug, `${slug} demo`);
  control.prepare('INSERT INTO store_shard_assignments (assignment_id, store_id, shard_key) VALUES (?, ?, ?)')
    .run(`assign-${storeId}`, storeId, 'tenant-shard-01');
  data.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?)').run(storeId);
}
assert.equal(control.prepare('SELECT count(*) AS n FROM store_shard_assignments WHERE shard_key = ? AND retired_at IS NULL').get('tenant-shard-01').n, 2, 'multiple stores can share a shard');
const insertDebt = data.prepare(`INSERT INTO merchant_debts
  (tenant_id, debt_id, request_id, request_hash, debtor_name_ciphertext, encryption_key_version, amount_minor, occurred_at)
  VALUES (?, ?, ?, ?, ?, 1, ?, '2026-11-29T12:00:00.000Z')`);
insertDebt.run('tenant_alpha_0001', 'alpha-debt-00000001', 'alpha-debt-request-000001', 'a'.repeat(64), 'encrypted-name-placeholder', 10000);
data.prepare(`INSERT INTO merchant_debt_payments
  (tenant_id, payment_id, debt_id, request_id, request_hash, amount_minor, received_at)
  VALUES (?, ?, ?, ?, ?, ?, '2026-11-29T13:00:00.000Z')`)
  .run('tenant_alpha_0001', 'alpha-payment-000001', 'alpha-debt-00000001', 'alpha-payment-request-001', 'b'.repeat(64), 6000);
assert.throws(() => data.prepare(`INSERT INTO merchant_debt_payments
  (tenant_id, payment_id, debt_id, request_id, request_hash, amount_minor, received_at)
  VALUES (?, ?, ?, ?, ?, ?, '2026-11-29T14:00:00.000Z')`)
  .run('tenant_alpha_0001', 'alpha-payment-000002', 'alpha-debt-00000001', 'alpha-payment-request-002', 'c'.repeat(64), 4001),
/debt_payment_exceeds_balance/u, 'the database trigger prevents over-collection even under concurrent requests');
assert.throws(() => data.prepare('UPDATE merchant_debts SET amount_minor = 1 WHERE tenant_id = ? AND debt_id = ?')
  .run('tenant_alpha_0001', 'alpha-debt-00000001'), /debt_records_are_immutable/u, 'debt principal records remain immutable');
assert.throws(() => data.prepare('DELETE FROM merchant_debt_payments WHERE tenant_id = ? AND payment_id = ?')
  .run('tenant_alpha_0001', 'alpha-payment-000001'), /debt_payment_ledger_is_append_only/u, 'payment history is append-only');
data.prepare(`INSERT INTO merchant_debt_voids (tenant_id, debt_id, request_id, request_hash, actor_id)
  VALUES (?, ?, ?, ?, ?)`).run('tenant_alpha_0001', 'alpha-debt-00000001', 'alpha-debt-void-000001', 'd'.repeat(64), 'merchant-1');
assert.throws(() => data.prepare(`INSERT INTO merchant_debt_payments
  (tenant_id, payment_id, debt_id, request_id, request_hash, amount_minor, received_at)
  VALUES (?, ?, ?, ?, ?, ?, '2026-11-29T15:00:00.000Z')`)
  .run('tenant_alpha_0001', 'alpha-payment-void-001', 'alpha-debt-00000001', 'alpha-payment-void-001', 'e'.repeat(64), 100),
/debt_is_voided/u, 'voided debts cannot accept any later collections');
assert.throws(() => data.prepare('UPDATE merchant_debt_voids SET actor_id = ? WHERE tenant_id = ? AND debt_id = ?')
  .run('other-actor', 'tenant_alpha_0001', 'alpha-debt-00000001'), /debt_void_ledger_is_append_only/u, 'debt removal records are immutable');
assert.throws(() => data.prepare('DELETE FROM merchant_debt_voids WHERE tenant_id = ? AND debt_id = ?')
  .run('tenant_alpha_0001', 'alpha-debt-00000001'), /debt_void_ledger_is_append_only/u, 'debt removal records remain retained');
assert.equal(data.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'tenant_invoice_batches'").get().n, 1);
assert.equal(data.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'tenant_invoice_batches_time_idx'").get().n, 1,
  'compact invoice reads retain their chronological index');
assert.equal(data.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'tenant_invoice_voids_time_idx'").get().n, 0,
  'the unused return-time index is removed without changing invoice reads');
assert.match(data.prepare(`EXPLAIN QUERY PLAN SELECT batch_id FROM tenant_invoice_batches
  WHERE tenant_id = 'tenant_alpha_0001' ORDER BY created_at DESC, batch_id LIMIT 200`).all()
  .map(row => row.detail).join(' '), /tenant_invoice_batches_time_idx/u,
  'ordered invoice history continues to use its read index');
const batchPayload = JSON.stringify({ version: 1, tenantId: 'tenant_alpha_0001', invoices: [{ invoiceId: 'batch-sale-0001' }] });
data.prepare(`INSERT INTO tenant_invoice_batches (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('tenant_alpha_0001', 'batch-test-000001', 'batch-request-test-0001', 'a'.repeat(64), 0, 1, batchPayload, Buffer.byteLength(batchPayload));
assert.equal(data.prepare('SELECT invoice_count FROM tenant_invoice_batches WHERE tenant_id = ? AND batch_id = ?').get('tenant_alpha_0001', 'batch-test-000001').invoice_count, 1);
assert.throws(() => data.prepare(`INSERT INTO tenant_invoice_batches (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('tenant_alpha_0001', 'batch-test-000002', 'batch-request-test-0001', 'b'.repeat(64), 0, 1, batchPayload, Buffer.byteLength(batchPayload)), /UNIQUE constraint failed/,
  'batch retries cannot reuse an idempotency request ID for different stored batches');
assert.throws(() => data.prepare(`INSERT INTO tenant_invoice_batches (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('tenant_alpha_0001', 'batch-test-000003', 'batch-request-test-0003', 'c'.repeat(64), 0, 1, '{invalid', 8), /CHECK constraint failed/,
  'database rejects malformed invoice batch JSON');

const insertProduct = data.prepare(`INSERT INTO products (tenant_id, product_id, sku, name, retail_price_minor, stock_on_hand)
  VALUES (?, ?, ?, ?, ?, ?)`);
insertProduct.run('tenant_alpha_0001', 'product-1', 'A-1', 'مياه ألف', 8000, 5);
insertProduct.run('tenant_bravo_0002', 'product-1', 'B-1', 'مياه باء', 9500, 8);
insertProduct.run('tenant_bravo_0002', 'bravo-only-product', 'B-2', 'منتج خاص بباء', 1000, 1);
assert.equal(data.prepare('SELECT name FROM products WHERE tenant_id = ? AND product_id = ?').get('tenant_alpha_0001', 'product-1').name, 'مياه ألف');
assert.equal(data.prepare('SELECT name FROM products WHERE tenant_id = ? AND product_id = ?').get('tenant_bravo_0002', 'product-1').name, 'مياه باء');

const insertSale = data.prepare(`INSERT INTO sales (tenant_id, sale_id, occurred_at, idempotency_key)
  VALUES (?, ?, '2026-11-29T12:00:00.000Z', ?)`);
insertSale.run('tenant_alpha_0001', 'sale-1', 'request-alpha-00000001');
const invoiceNumber = (id) => data.prepare('SELECT invoice_number FROM tenant_invoice_numbers WHERE tenant_id = ? AND invoice_id = ?').get('tenant_alpha_0001', id)?.invoice_number;
assert.equal(invoiceNumber('sale-1'), '001/2026', 'new relational invoices get the next annual sequence automatically');
data.prepare(`INSERT INTO sales (tenant_id, sale_id, occurred_at, idempotency_key)
  VALUES (?, ?, ?, ?)`).run('tenant_alpha_0001', 'annual-sale-2027', '2026-12-31T23:30:00.000Z', 'request-annual-sale-2027');
data.prepare(`INSERT INTO purchases (tenant_id, purchase_id, supplier_name, occurred_at, idempotency_key)
  VALUES (?, ?, ?, ?, ?)`).run('tenant_alpha_0001', 'annual-purchase-2027', 'Supplier', '2027-01-01T00:30:00+01:00', 'request-annual-purchase-2027');
assert.equal(invoiceNumber('annual-sale-2027'), '001/2027', 'annual sequence resets using the Algiers-local year boundary');
assert.equal(invoiceNumber('annual-purchase-2027'), '002/2027', 'sales and purchases share one annual sequence');
const insertSaleItem = data.prepare(`INSERT INTO sale_items
  (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor)
  VALUES (?, ?, ?, ?, ?, 2, 8000)`);
insertSaleItem.run('tenant_alpha_0001', 'sale-1', 0, 'product-1', 'مياه ألف');
assert.throws(() => insertSaleItem.run('tenant_alpha_0001', 'sale-1', 1, 'bravo-only-product', 'تسريب'), /FOREIGN KEY constraint failed/,
  'composite foreign keys reject a record from a different tenant');
assert.throws(() => insertSaleItem.run('tenant_bravo_0002', 'sale-1', 2, 'product-1', 'مياه باء'), /FOREIGN KEY constraint failed/,
  'a tenant cannot attach its item to another tenant’s sale');
assert.throws(() => insertProduct.run('tenant_alpha_0001', 'bad-product', 'BAD', 'سعر سالب', -1, 0), /CHECK constraint failed/,
  'database constraints reject invalid negative money');
assert.throws(() => data.prepare(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor)
  VALUES ('unknown_tenant_0000', 'x', 'خارج النطاق', 100)`).run(), /FOREIGN KEY constraint failed/,
  'tenant data cannot be created without a tenant registry row in the shard');

control.prepare(`INSERT INTO payment_verifications (
  verification_id, store_id, verified_by_admin_id, verified_at, reference_ciphertext, encryption_key_version, idempotency_key
) VALUES ('verify-1', 'tenant_alpha_0001', 'platform-owner', '2026-11-29T12:00:00.000Z', 'v1:nonce:ciphertext', 1, 'verify-request-00000001')`).run();
control.prepare(`INSERT INTO subscriptions (
  subscription_id, store_id, status, starts_at, ends_at, payment_verification_id, activated_by_admin_id
) VALUES ('subscription-1', 'tenant_alpha_0001', 'active', '2026-11-29T12:00:00.000Z', '2026-12-29T12:00:00.000Z', 'verify-1', 'platform-owner')`).run();
assert.throws(() => control.prepare(`INSERT INTO subscriptions (
  subscription_id, store_id, status, starts_at, ends_at, payment_verification_id, activated_by_admin_id
) VALUES ('subscription-2', 'tenant_alpha_0001', 'active', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', 'verify-1', 'platform-owner')`).run(), /UNIQUE constraint failed/,
  'a store cannot have two simultaneously active subscriptions');
assert.throws(() => control.prepare(`INSERT INTO subscriptions (
  subscription_id, store_id, status, starts_at, ends_at, payment_verification_id, activated_by_admin_id
) VALUES ('subscription-cross-store', 'tenant_bravo_0002', 'active', '2026-11-29T12:00:00.000Z', '2026-12-29T12:00:00.000Z', 'verify-1', 'platform-owner')`).run(), /FOREIGN KEY constraint failed/,
  'a payment verification cannot activate another store’s subscription');
assert.throws(() => control.prepare(`INSERT INTO store_shard_assignments (assignment_id, store_id, shard_key)
  VALUES ('assign-duplicate', 'tenant_alpha_0001', 'tenant-shard-01')`).run(), /UNIQUE constraint failed/,
  'a store has one current shard assignment');
assert.throws(() => control.prepare(`INSERT INTO payment_verifications (
  verification_id, store_id, verified_by_admin_id, verified_at, reference_ciphertext, idempotency_key
) VALUES ('verify-plaintext', 'tenant_alpha_0001', 'platform-owner', '2026-11-29T12:00:00.000Z', 'plaintext-ref', 'verify-request-00000002')`).run(), /CHECK constraint failed/,
  'a stored payment reference must carry encryption key version metadata');

assert.equal(control.prepare("SELECT count(*) AS n FROM pragma_table_info('admin_accounts') WHERE name LIKE '%secret%' OR name LIKE '%password%'").get().n, 0,
  'the control database never stores admin passwords or secrets');
assert.equal(control.prepare('PRAGMA foreign_key_check').all().length, 0);
assert.equal(data.prepare('PRAGMA foreign_key_check').all().length, 0);
assert.equal(legacyTenant.prepare('PRAGMA foreign_key_check').all().length, 0);

control.close();
migratedControl.close();
data.close();
tenantSnapshot.close();
legacyTenant.close();
console.log('Platform database schema tests passed: shared shard, tenant constraints, lifecycle and payment-link constraints, encryption-version metadata shape, and no credential columns.');
