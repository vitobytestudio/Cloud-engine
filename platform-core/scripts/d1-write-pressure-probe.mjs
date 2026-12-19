import { spawnSync } from 'node:child_process';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildInvoiceBatchProbeSql } from './invoice-batch-capacity-probe-sql.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
  throw new Error('Cloudflare credentials are required for this manually dispatched disposable-D1 probe.');
}
const tempDir = path.join(tmpdir(), `sayyer-d1-pressure-${randomUUID()}`);
await mkdir(tempDir, { recursive: true, mode: 0o700 });
const run = (args, label) => {
  const child = spawnSync('npx', ['--yes', 'wrangler@4.173.1', ...args], {
    cwd: root, env: process.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (child.error || child.status !== 0) {
    const output = `${child.stdout || ''}\n${child.stderr || ''}`;
    const reason = /account[_ -]limit/iu.test(output) ? 'account resource limit'
      : /too many sql variables/iu.test(output) ? 'D1 SQL variable limit'
        : /too large|request.{0,20}size|query.{0,20}size/iu.test(output) ? 'D1 query size limit'
          : /no such table/iu.test(output) ? 'temporary-schema table missing'
            : /no such column/iu.test(output) ? 'temporary-schema column missing'
              : /syntax error|incomplete input/iu.test(output) ? 'SQLite syntax validation'
                : /constraint failed|constraint violation/iu.test(output) ? 'synthetic-data constraint validation'
                  : /unauthori[sz]ed|authentication|invalid api token/iu.test(output) ? 'Cloudflare authentication'
                    : 'Cloudflare or Wrangler request failure';
    throw new Error(`${label} failed: ${reason}; raw output withheld.`);
  }
  return child.stdout;
};
const parseJson = (text, label) => {
  try { return JSON.parse(text); } catch { throw new Error(`${label} returned invalid JSON.`); }
};
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const rowsWritten = payload => payload.reduce((sum, entry) => sum + (Number(entry?.meta?.rows_written) || 0), 0);
const statementsMeta = payload => payload.map(entry => entry?.meta || {});
const sqlResultRows = payload => payload.flatMap(entry => entry?.results || []);
const productIds = Array.from({ length: 40 }, (_, index) => `product-${String(index + 1).padStart(2, '0')}`);
const stockSeed = JSON.stringify(Object.fromEntries(productIds.map(productId => [productId, 100_000])));
const probeName = `sayyer-pressure-${randomUUID().replaceAll('-', '').slice(0, 18)}`;
const configPath = path.join(tempDir, 'wrangler.d1-pressure-probe.toml');
let created = false;
let failure;
const result = {
  method: 'Managed D1 benchmark on one uniquely named disposable database. Scenarios: current materialized stock at 20 (control), 50, 100, plus a 20-invoice stock-snapshot prototype that stores all inventory balances in one tenant_state JSON value. No production database is bound or queried.',
  scenarios: [],
  validations: {},
  cleanup: { status: 'not-run' },
};

async function cleanup() {
  if (!created) return { status: 'no-temporary-database-created' };
  const inventory = parseJson(run(['d1', 'list', '--json'], 'List D1 during probe cleanup'), 'D1 cleanup listing');
  if (!inventory.some(item => item?.name === probeName)) return { status: 'already-absent' };
  run(['d1', 'delete', probeName, '--skip-confirmation'], 'Delete disposable D1 pressure probe');
  const after = parseJson(run(['d1', 'list', '--json'], 'Verify D1 probe cleanup'), 'D1 cleanup verification');
  if (after.some(item => item?.name === probeName)) throw new Error('Disposable D1 cleanup did not verify.');
  return { status: 'temporary-database-removed' };
}

function applyDeltas(stock, deltas) {
  for (const [id, delta] of Object.entries(deltas)) {
    const next = stock.get(id) + Number(delta);
    if (!Number.isSafeInteger(next) || next < 0) throw new Error('The synthetic inventory model produced invalid stock.');
    stock.set(id, next);
  }
}

async function executeSql(sql, label) {
  return parseJson(run(['d1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
    '--command', sql, '--json'], label), label);
}

async function setupScenario(id, index) {
  const tenantIds = Array.from({ length: 20 }, (_, tenantIndex) => `pressure-${id}-tenant-${String(tenantIndex + 1).padStart(3, '0')}`);
  const seed = tenantIds.map(tenantId => `(${quote(tenantId)})`).join(',');
  const tenantSeed = await executeSql(`INSERT INTO tenant_state (tenant_id) VALUES ${seed};`, `Seed ${id} tenants`);
  const products = tenantIds.flatMap(tenantId => productIds.map((productId, productIndex) =>
    `(${quote(tenantId)}, ${quote(productId)}, ${quote(`Synthetic ${productIndex + 1}`)}, 1000, 500, 100000)`));
  let seedWrites = rowsWritten(tenantSeed);
  for (let offset = 0; offset < products.length; offset += 100) {
    const seeded = await executeSql(`INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand)
      VALUES ${products.slice(offset, offset + 100).join(',')};`, `Seed ${id} product catalog`);
    seedWrites += rowsWritten(seeded);
  }
  if (index === 3) {
    await executeSql(`UPDATE tenant_state SET stock_snapshot_json = ${quote(stockSeed)}
      WHERE tenant_id IN (${tenantIds.map(quote).join(',')});`, 'Seed snapshot prototype');
  }
  return { tenantIds, seedWrites };
}

async function runScenario({ id, batchSize, inventoryMode, tenantIds }) {
  const batchCount = 40; // two serial batches for each of 20 synthetic tenants
  const revisions = new Map(tenantIds.map(tenantId => [tenantId, 0]));
  const expectedStocks = new Map(tenantIds.map(tenantId => [tenantId,
    new Map(productIds.map(productId => [productId, 100_000]))]));
  const categories = { revisionFence: 0, productRows: 0, compactBatchAndIndexes: 0, legacyAudit: 0 };
  const elapsedMs = [];
  let measuredWrites = 0, measuredReads = 0, invoices = 0;
  let firstSale, firstPurchase, returnTenant;

  for (let group = 0; group < 20; group += 1) {
    const tenantId = tenantIds[group];
    for (let round = 0; round < 2; round += 1) {
      const batchNo = group + 1 + round * 20;
      const built = buildInvoiceBatchProbeSql({ tenantId, batchNo, baseRevision: revisions.get(tenantId),
        batchSize, inventoryMode, startingStock: expectedStocks.get(tenantId) });
      revisions.set(tenantId, revisions.get(tenantId) + 1);
      if (inventoryMode === 'snapshot') expectedStocks.set(tenantId, new Map(Object.entries(built.stockAfter).map(([key, value]) => [key, Number(value)])));
      else applyDeltas(expectedStocks.get(tenantId), built.stockDeltas);
      invoices += built.invoiceCount;
      if (group === 0 && round === 0) {
        returnTenant = tenantId;
        firstSale = built.invoices.find(invoice => invoice.type === 'sale');
        firstPurchase = built.invoices.find(invoice => invoice.type === 'purchase');
      }
      const started = performance.now();
      const payload = await executeSql(built.sql, `Measure ${id} compact batch`);
      elapsedMs.push(performance.now() - started);
      const metadata = statementsMeta(payload);
      const statementsPerBatch = inventoryMode === 'snapshot' ? 2 : 3;
      if (metadata.length !== statementsPerBatch) throw new Error(`${id} returned unexpected per-statement D1 metadata.`);
      categories.revisionFence += Number(metadata[0].rows_written) || 0;
      if (inventoryMode === 'snapshot') {
        categories.compactBatchAndIndexes += Number(metadata[1].rows_written) || 0;
      } else {
        categories.productRows += Number(metadata[1].rows_written) || 0;
        categories.compactBatchAndIndexes += Number(metadata[2].rows_written) || 0;
      }
      measuredWrites += rowsWritten(payload);
      measuredReads += metadata.reduce((sum, item) => sum + (Number(item.rows_read) || 0), 0);
    }
  }

  const tenantListSql = tenantIds.map(quote).join(',');
  const integrityPayload = await executeSql(`SELECT tenant_id, revision, stock_snapshot_json FROM tenant_state
    WHERE tenant_id IN (${tenantListSql}) ORDER BY tenant_id;
    SELECT COUNT(*) AS batches, COALESCE(SUM(invoice_count), 0) AS invoices
      FROM tenant_invoice_batches WHERE batch_id LIKE ${quote(`batch-${inventoryMode}-${batchSize}-%`)};
    SELECT (SELECT COUNT(*) FROM sales) AS legacy_sales,
      (SELECT COUNT(*) FROM purchases) AS legacy_purchases,
      (SELECT COUNT(*) FROM inventory_movements) AS legacy_movements;`, `Verify ${id} D1 integrity`);
  const returned = sqlResultRows(integrityPayload);
  const states = returned.filter(row => typeof row.tenant_id === 'string');
  const summary = returned.find(row => Object.hasOwn(row, 'batches'));
  const legacy = returned.find(row => Object.hasOwn(row, 'legacy_sales'));
  if (states.length !== tenantIds.length || Number(summary?.batches) !== batchCount
    || Number(summary?.invoices) !== invoices || !legacy
    || Number(legacy.legacy_sales) !== 0 || Number(legacy.legacy_purchases) !== 0 || Number(legacy.legacy_movements) !== 0) {
    throw new Error(`${id} integrity counts mismatch: tenants=${states.length}/${tenantIds.length}, batches=${summary?.batches ?? 'missing'}/${batchCount}, invoices=${summary?.invoices ?? 'missing'}/${invoices}, legacy=${legacy ? `${legacy.legacy_sales}/${legacy.legacy_purchases}/${legacy.legacy_movements}` : 'missing'}.`);
  }
  for (const row of states) {
    if (Number(row.revision) !== 2) throw new Error(`${id} revision integrity check failed.`);
    if (inventoryMode === 'snapshot') {
      const actual = JSON.parse(row.stock_snapshot_json);
      for (const productId of productIds) {
        if (Number(actual[productId]) !== expectedStocks.get(row.tenant_id).get(productId)) {
          throw new Error(`${id} stock snapshot accuracy check failed.`);
        }
      }
    }
  }
  if (inventoryMode === 'materialized') {
    const productPayload = await executeSql(`SELECT tenant_id, product_id, stock_on_hand FROM products
      WHERE tenant_id IN (${tenantListSql});`, `Verify ${id} materialized stock`);
    const actualRows = sqlResultRows(productPayload);
    if (actualRows.length !== 20 * productIds.length) throw new Error(`${id} materialized catalog integrity failed.`);
    for (const row of actualRows) {
      if (Number(row.stock_on_hand) !== expectedStocks.get(row.tenant_id).get(row.product_id)) {
        throw new Error(`${id} materialized stock accuracy check failed.`);
      }
    }
  }

  // Verify that a stale revision yields no write (the application maps this conflict to HTTP 409).
  const staleConflict = await executeSql(`UPDATE tenant_state SET revision = revision + 1
    WHERE tenant_id = ${quote(tenantIds[0])} AND revision = 0;`, `Check ${id} stale revision conflict`);
  if (rowsWritten(staleConflict) !== 0) throw new Error(`${id} stale revision unexpectedly wrote rows.`);

  // Exercise a sale return and a purchase void after measurement; mutations are excluded from benchmark totals.
  for (const [invoice, voidNumber] of [[firstSale, 1], [firstPurchase, 2]]) {
    const voidToken = `pressure-void-${id}-${voidNumber}`;
    const inverse = new Map();
    for (const item of invoice.items) {
      const delta = invoice.type === 'sale' ? item.quantity : -item.quantity;
      inverse.set(item.productId, (inverse.get(item.productId) || 0) + delta);
    }
    const after = new Map(expectedStocks.get(returnTenant));
    for (const [productId, delta] of inverse) after.set(productId, after.get(productId) + delta);
    const baseRevision = voidNumber + 1;
    const tokenUpdate = inventoryMode === 'snapshot'
      ? `UPDATE tenant_state SET revision = ${baseRevision + 1}, batch_write_token = ${quote(voidToken)},
          stock_snapshot_json = ${quote(JSON.stringify(Object.fromEntries(after)))}
        WHERE tenant_id = ${quote(returnTenant)} AND revision = ${baseRevision};`
      : `UPDATE tenant_state SET revision = ${baseRevision + 1}, batch_write_token = ${quote(voidToken)}
        WHERE tenant_id = ${quote(returnTenant)} AND revision = ${baseRevision};`;
    const stockUpdate = inventoryMode === 'snapshot' ? '' : `UPDATE products SET stock_on_hand = stock_on_hand + COALESCE((
        SELECT CAST(json_extract(d.value, '$.delta') AS INTEGER) FROM json_each(${quote(JSON.stringify(
          [...inverse].map(([productId, delta]) => ({ productId, delta }))
        ))}) d WHERE json_extract(d.value, '$.productId') = products.product_id), 0)
      WHERE tenant_id = ${quote(returnTenant)}
        AND product_id IN (SELECT json_extract(value, '$.productId') FROM json_each(${quote(JSON.stringify(
          [...inverse].map(([productId, delta]) => ({ productId, delta }))
        ))}))
        AND EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ${quote(returnTenant)} AND batch_write_token = ${quote(voidToken)});`;
    const markerInsert = `INSERT INTO tenant_invoice_voids (tenant_id, invoice_id, invoice_type, request_id, actor_id, base_revision)
      SELECT ${quote(returnTenant)}, ${quote(invoice.invoiceId)}, ${quote(invoice.type)},
        ${quote(`pressure-void-request-${id}-${voidNumber}`)}, 'capacity-probe', ${baseRevision}
      WHERE EXISTS (SELECT 1 FROM tenant_state WHERE tenant_id = ${quote(returnTenant)} AND batch_write_token = ${quote(voidToken)});`;
    const mutation = await executeSql(`${tokenUpdate}\n${stockUpdate}\n${markerInsert}`, `Verify ${id} return/void integrity`);
    const mutationMeta = statementsMeta(mutation);
    if (Number(mutationMeta[0]?.changes) !== 1 || Number(mutationMeta.at(-1)?.changes) !== 1) {
      throw new Error(`${id} sale return or purchase void did not commit its marker and revision.`);
    }
    expectedStocks.set(returnTenant, after);
  }
  const finalRead = await executeSql(inventoryMode === 'snapshot'
    ? `SELECT revision, stock_snapshot_json FROM tenant_state WHERE tenant_id = ${quote(returnTenant)};
       SELECT COUNT(*) AS voids FROM tenant_invoice_voids WHERE tenant_id = ${quote(returnTenant)};`
    : `SELECT revision FROM tenant_state WHERE tenant_id = ${quote(returnTenant)};
       SELECT product_id, stock_on_hand FROM products WHERE tenant_id = ${quote(returnTenant)};
       SELECT COUNT(*) AS voids FROM tenant_invoice_voids WHERE tenant_id = ${quote(returnTenant)};`, `Verify ${id} final return stock`);
  const finalRows = sqlResultRows(finalRead);
  const finalState = finalRows.find(row => Object.hasOwn(row, 'revision'));
  const voidCount = finalRows.find(row => Object.hasOwn(row, 'voids'));
  if (Number(finalState?.revision) !== 4 || Number(voidCount?.voids) !== 2) throw new Error(`${id} final void state check failed.`);
  if (inventoryMode === 'snapshot') {
    const finalStock = JSON.parse(finalState.stock_snapshot_json);
    for (const productId of productIds) {
      if (Number(finalStock[productId]) !== expectedStocks.get(returnTenant).get(productId)) {
        throw new Error(`${id} returned snapshot stock is inaccurate.`);
      }
    }
  } else {
    const finalProducts = finalRows.filter(row => typeof row.product_id === 'string');
    if (finalProducts.length !== productIds.length) throw new Error(`${id} final catalog is incomplete.`);
    for (const row of finalProducts) {
      if (Number(row.stock_on_hand) !== expectedStocks.get(returnTenant).get(row.product_id)) {
        throw new Error(`${id} returned materialized stock is inaccurate.`);
      }
    }
  }

  const perBatch = measuredWrites / batchCount;
  const perInvoice = measuredWrites / invoices;
  const rowsPerMerchant500 = perInvoice * 500;
  return {
    id,
    inventoryMode,
    batchSize,
    batches: batchCount,
    invoices,
    linesPerInvoice: 3,
    compactRowsWritten: measuredWrites,
    measuredRowsWrittenPerBatch: Number(perBatch.toFixed(4)),
    measuredRowsWrittenPerInvoice: Number(perInvoice.toFixed(6)),
    categoryRowsPerBatch: Object.fromEntries(Object.entries(categories).map(([key, value]) => [key, Number((value / batchCount).toFixed(4))])),
    rowsReadDuringBatchWrites: measuredReads,
    requestLatencyMs: { p50: Number([...elapsedMs].sort((a, b) => a - b)[Math.floor(elapsedMs.length * 0.5)].toFixed(2)),
      p95: Number([...elapsedMs].sort((a, b) => a - b)[Math.ceil(elapsedMs.length * 0.95) - 1].toFixed(2)) },
    rowsPerMerchantAt500InvoicesPerDay: Number(rowsPerMerchant500.toFixed(2)),
    merchantsAt100kAnd500PerDay: Math.floor(100_000 / rowsPerMerchant500),
    integrity: { allInvoiced: true, noLegacyOrMovementDuplicates: true, staleRevisionRejected: true,
      saleReturnRestoresStock: true, purchaseVoidReversesStock: true, rowCountAndStockAccurate: true },
    setupRowsWritten: 0,
  };
}

try {
  run(['d1', 'create', probeName, '--binding', 'CAPACITY_PROBE_DB'], 'Create disposable D1 pressure database');
  created = true;
  const inventory = parseJson(run(['d1', 'list', '--json'], 'Resolve disposable D1 ID'), 'D1 inventory');
  const found = inventory.filter(item => item?.name === probeName);
  const databaseId = found.length === 1 ? (found[0].uuid ?? found[0].database_id) : null;
  if (typeof databaseId !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(databaseId)) throw new Error('Temporary D1 ID was not unique.');
  await writeFile(configPath, `name = "sayyer-d1-write-pressure-probe"\ncompatibility_date = "2026-11-29"\n\n[[d1_databases]]\nbinding = "CAPACITY_PROBE_DB"\ndatabase_name = "${probeName}"\ndatabase_id = "${databaseId}"\nmigrations_dir = "${path.join(root, 'database/tenant-shard-migrations')}"\n`, { mode: 0o600 });
  run(['d1', 'migrations', 'apply', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath], 'Apply tenant migrations to disposable D1');
  await executeSql("ALTER TABLE tenant_state ADD COLUMN stock_snapshot_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(stock_snapshot_json));",
    'Add probe-only stock snapshot column');

  const definitions = [
    { id: 'materialized20', batchSize: 20, inventoryMode: 'materialized' },
    { id: 'materialized50', batchSize: 50, inventoryMode: 'materialized' },
    { id: 'materialized100', batchSize: 100, inventoryMode: 'materialized' },
    { id: 'snapshot20', batchSize: 20, inventoryMode: 'snapshot' },
  ];
  let setupWrites = 0;
  for (let index = 0; index < definitions.length; index += 1) {
    const definition = definitions[index];
    const setup = await setupScenario(definition.id, index);
    definition.tenantIds = setup.tenantIds;
    setupWrites += setup.seedWrites;
  }
  if (setupWrites >= 20_000) throw new Error('Probe-only setup reached its write-safety bound.');
  for (const definition of definitions) result.scenarios.push(await runScenario(definition));
  result.validations = {
    schemaMigrationsAppliedOnlyToDisposableD1: true,
    optionA50And100BatchValidationPassed: true,
    optionBSnapshotDeltaPrototypePassedTemporaryFunctionalChecks: true,
    allScenariosPassed409VoidReturnAndStockIntegrity: true,
    stockSnapshotColumnExistsOnlyOnDisposableDatabase: true,
    setupRowsWritten: setupWrites,
    noProductionD1DatabaseWasBoundOrQueried: true,
  };
} catch (error) {
  failure = error instanceof Error ? error.message : 'D1 write pressure probe failed.';
} finally {
  try { result.cleanup = await cleanup(); }
  catch { result.cleanup = { status: 'failed-verification', actionRequired: `Check isolated D1 resource ${probeName}` }; failure ??= 'Temporary D1 cleanup did not verify.'; }
  await rm(tempDir, { recursive: true, force: true });
}

result.status = failure ? 'failed' : 'passed';
const serialized = JSON.stringify(result, null, 2);
console.log(serialized);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY,
  `## Disposable managed-D1 write-pressure experiment\n\n\`\`\`json\n${serialized}\n\`\`\`\n`);
if (!failure && ['temporary-database-removed', 'already-absent'].includes(result.cleanup.status)) {
  const outputs = result.scenarios.flatMap(scenario => [
    [`${scenario.id}_rows_per_batch`, scenario.measuredRowsWrittenPerBatch],
    [`${scenario.id}_rows_per_invoice`, scenario.measuredRowsWrittenPerInvoice],
    [`${scenario.id}_rows_per_merchant_500`, scenario.rowsPerMerchantAt500InvoicesPerDay],
    [`${scenario.id}_merchants_at_100k_500`, scenario.merchantsAt100kAnd500PerDay],
    [`${scenario.id}_p50_ms`, scenario.requestLatencyMs.p50],
    [`${scenario.id}_p95_ms`, scenario.requestLatencyMs.p95],
  ]).map(([key, value]) => `${key}=${value}`).join('\n') + '\n';
  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, outputs, { mode: 0o600 });
  console.log(`::notice title=D1 write-pressure results::${JSON.stringify(result.scenarios.map(({ id, measuredRowsWrittenPerBatch, measuredRowsWrittenPerInvoice, rowsPerMerchantAt500InvoicesPerDay, merchantsAt100kAnd500PerDay }) => ({ id, measuredRowsWrittenPerBatch, measuredRowsWrittenPerInvoice, rowsPerMerchantAt500InvoicesPerDay, merchantsAt100kAnd500PerDay })))}`);
}
if (failure || !['temporary-database-removed', 'already-absent'].includes(result.cleanup.status)) {
  console.error(`::error::${failure || 'Temporary D1 cleanup was not confirmed.'}`);
  process.exitCode = 1;
}
