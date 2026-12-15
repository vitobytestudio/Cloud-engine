import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { recordTenantInvoice, TenantInvoiceError } from '../database/postgres/repository.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const schema = await readFile(path.join(root, 'database/postgres/migrations/0001_tenant_data.sql'), 'utf8');
const runtimeRoleMigration = await readFile(path.join(root, 'database/postgres/migrations/0002_runtime_role.sql'), 'utf8');
const publicApiLockdownMigration = await readFile(path.join(root, 'database/postgres/migrations/0003_public_api_lockdown.sql'), 'utf8');

test('PostgreSQL tenant schema partitions transactional data and enforces RLS isolation', async () => {
  const db = new PGlite();
  try {
    await db.exec(schema);
    await db.exec('CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;');
    await db.exec(runtimeRoleMigration);
    await db.exec(publicApiLockdownMigration);
    await db.exec('SET ROLE sayyer_app;');
    const accessAudit = await db.query(`SELECT
      has_schema_privilege('anon', 'public', 'USAGE') AS anon_schema_usage,
      has_schema_privilege('authenticated', 'public', 'USAGE') AS authenticated_schema_usage,
      has_schema_privilege('service_role', 'public', 'USAGE') AS service_schema_usage,
      has_schema_privilege('sayyer_app', 'public', 'USAGE') AS worker_schema_usage,
      has_table_privilege('anon', 'products', 'TRUNCATE') AS anon_can_truncate,
      has_table_privilege('service_role', 'products', 'SELECT') AS service_can_select,
      has_table_privilege('sayyer_app', 'products', 'SELECT') AS worker_can_select,
      has_table_privilege('sayyer_app', 'products', 'TRUNCATE') AS worker_can_truncate,
      has_table_privilege('sayyer_app', 'tenant_data_migrations', 'SELECT') AS worker_can_read_migrations`);
    assert.deepEqual(accessAudit.rows[0], {
      anon_schema_usage: false,
      authenticated_schema_usage: false,
      service_schema_usage: false,
      worker_schema_usage: true,
      anon_can_truncate: false,
      service_can_select: false,
      worker_can_select: true,
      worker_can_truncate: false,
      worker_can_read_migrations: false,
    });
    await assert.rejects(db.query('SELECT * FROM tenant_data_migrations'), /permission denied/iu);
    const partitions = await db.query(`SELECT inhparent::regclass::text AS parent, count(*)::int AS count
      FROM pg_inherits WHERE inhparent::regclass::text IN
        ('products', 'sales', 'sale_items', 'purchases', 'purchase_items', 'inventory_movements', 'sync_receipts', 'tenant_audit_events')
      GROUP BY inhparent ORDER BY parent`);
    assert.equal(partitions.rows.length, 8);
    assert.ok(partitions.rows.every(row => row.count === 16));

    const noContext = await db.query('SELECT count(*)::int AS count FROM products');
    assert.equal(noContext.rows[0].count, 0);
    await assert.rejects(
      db.query(`INSERT INTO tenant_state (tenant_id) VALUES ('tenant-alpha')`),
      /row-level security|policy/iu,
    );

    await db.exec(`BEGIN;
      SELECT set_config('app.tenant_id', 'tenant-alpha', true);
      INSERT INTO tenant_state (tenant_id) VALUES ('tenant-alpha');
      INSERT INTO products (tenant_id, product_id, name, retail_price_minor, stock_on_hand)
        VALUES ('tenant-alpha', 'product-1', 'Test product', 100, 50);
      INSERT INTO sales (tenant_id, sale_id, occurred_at, idempotency_key)
        VALUES ('tenant-alpha', 'sale-1', now(), 'idempotency-alpha-0001');
      INSERT INTO sale_items (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor)
        VALUES ('tenant-alpha', 'sale-1', 0, 'product-1', 'Test product', 2, 100);
      UPDATE products SET stock_on_hand = stock_on_hand - 2
        WHERE tenant_id = 'tenant-alpha' AND product_id = 'product-1' AND stock_on_hand >= 2;
      INSERT INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, occurred_at)
        VALUES ('tenant-alpha', 'move-1', 'product-1', -2, 'sale', 'sale-1', now());
      UPDATE tenant_state SET revision = revision + 1 WHERE tenant_id = 'tenant-alpha';
      INSERT INTO tenant_audit_events (tenant_id, event_id, action)
        VALUES ('tenant-alpha', 'audit-1', 'sale.created');
      COMMIT;`);

    const ownRows = await db.query(`SELECT count(*)::int AS count FROM sales WHERE tenant_id='tenant-alpha'`);
    assert.equal(ownRows.rows[0].count, 0, 'SET LOCAL tenant context is cleared on commit');
    await db.exec(`BEGIN; SELECT set_config('app.tenant_id', 'tenant-alpha', true);`);
    const visibleRows = await db.query('SELECT count(*)::int AS count FROM sales');
    assert.equal(visibleRows.rows[0].count, 1);
    await db.exec('COMMIT');

    await recordTenantInvoice(db, {
      tenantId: 'tenant-alpha', type: 'sale', recordId: 'sale-repo-1',
      idempotencyKey: 'idempotency-repo-sale-01', occurredAt: new Date().toISOString(), createdBy: 'merchant-alpha',
      items: [{ productId: 'product-1', quantity: 2, unitPriceMinor: 120 }],
    });
    await recordTenantInvoice(db, {
      tenantId: 'tenant-alpha', type: 'purchase', recordId: 'purchase-repo-1',
      idempotencyKey: 'idempotency-repo-purchase-01', occurredAt: new Date().toISOString(), createdBy: 'merchant-alpha',
      supplierName: 'Test supplier', items: [{ productId: 'product-1', quantity: 3, unitPriceMinor: 80 }],
    });
    await db.exec(`BEGIN; SELECT set_config('app.tenant_id', 'tenant-alpha', true);`);
    const repoState = await db.query(`SELECT p.stock_on_hand, p.cost_price_minor, ts.revision,
        (SELECT count(*)::int FROM sales WHERE tenant_id='tenant-alpha') AS sales,
        (SELECT count(*)::int FROM purchases WHERE tenant_id='tenant-alpha') AS purchases,
        (SELECT count(*)::int FROM inventory_movements WHERE tenant_id='tenant-alpha') AS movements
      FROM products p JOIN tenant_state ts USING (tenant_id)
      WHERE p.product_id='product-1' AND p.tenant_id='tenant-alpha'`);
    assert.equal(Number(repoState.rows[0].stock_on_hand), 49);
    assert.equal(Number(repoState.rows[0].cost_price_minor), 80);
    assert.equal(Number(repoState.rows[0].revision), 3);
    assert.equal(Number(repoState.rows[0].sales), 2);
    assert.equal(Number(repoState.rows[0].purchases), 1);
    assert.equal(Number(repoState.rows[0].movements), 3);
    await db.exec('COMMIT');

    await assert.rejects(recordTenantInvoice(db, {
      tenantId: 'tenant-alpha', type: 'sale', recordId: 'sale-stock-conflict',
      idempotencyKey: 'idempotency-stock-conflict', occurredAt: new Date().toISOString(), createdBy: 'merchant-alpha',
      items: [{ productId: 'product-1', quantity: 1000, unitPriceMinor: 120 }],
    }), error => error instanceof TenantInvoiceError && error.code === 'stock_conflict');
    await db.exec(`BEGIN; SELECT set_config('app.tenant_id', 'tenant-alpha', true);`);
    const rollbackCheck = await db.query(`SELECT count(*)::int AS count FROM sales WHERE sale_id='sale-stock-conflict'`);
    assert.equal(rollbackCheck.rows[0].count, 0);
    await db.exec('COMMIT');

    await db.exec(`BEGIN; SELECT set_config('app.tenant_id', 'tenant-beta', true); INSERT INTO tenant_state (tenant_id) VALUES ('tenant-beta');`);
    const crossTenantRows = await db.query("SELECT count(*)::int AS count FROM products WHERE tenant_id='tenant-alpha'");
    assert.equal(crossTenantRows.rows[0].count, 0);
    await assert.rejects(
      db.query(`INSERT INTO sales (tenant_id, sale_id, occurred_at, idempotency_key)
        VALUES ('tenant-alpha', 'forbidden-sale', now(), 'idempotency-beta-0001')`),
      /row-level security|policy/iu,
    );
    await db.exec('ROLLBACK');
  } finally {
    await db.close();
  }
});
