import { spawnSync } from 'node:child_process';
import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const token = process.env.CLOUDFLARE_API_TOKEN || '';
const accountId = process.env.CLOUDFLARE_ACCOUNT_ID || '';
if (!token || !accountId) throw new Error('Cloudflare credentials are required for this manually dispatched probe.');
const tempDir = path.join(tmpdir(), `sayyer-invoice-batch-probe-${randomUUID()}`);
await mkdir(tempDir, { recursive: true, mode: 0o700 });

const run = (args, label) => {
  const result = spawnSync('npx', ['--yes', 'wrangler@4.173.1', ...args], {
    cwd: root, env: process.env, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) {
    const output = `${result.stdout || ''}\n${result.stderr || ''}`;
    const reason = /account[_ -]limit/iu.test(output) ? 'account resource limit'
      : /too many sql variables/iu.test(output) ? 'D1 SQL variable limit'
        : /too large|request.{0,20}size|query.{0,20}size/iu.test(output) ? 'D1 query size limit'
          : /no such table/iu.test(output) ? 'missing table in temporary schema'
            : /no such column/iu.test(output) ? 'missing column in temporary schema'
              : /syntax error|incomplete input/iu.test(output) ? 'SQLite syntax validation'
                : /constraint failed|constraint violation/iu.test(output) ? 'synthetic data constraint validation'
                  : /unauthori[sz]ed|authentication|invalid api token/iu.test(output) ? 'Cloudflare authentication'
                    : 'Cloudflare or Wrangler request failure';
    throw new Error(`${label} failed: ${reason}; raw output was withheld.`);
  }
  return result.stdout;
};
const parseJson = (text, label) => {
  try { return JSON.parse(text); } catch { throw new Error(`${label} returned invalid JSON.`); }
};
const finiteNumber = value => Number.isFinite(Number(value)) ? Number(value) : null;
const sqlString = value => `'${String(value).replaceAll("'", "''")}'`;
const firstId = (records, name) => {
  const found = records.filter(item => item?.name === name);
  const id = found.length === 1 ? (found[0].uuid ?? found[0].database_id) : null;
  if (typeof id !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(id)) throw new Error(`Could not uniquely resolve D1 database ${name}.`);
  return id;
};
const takeMetadata = payload => payload.map(result => result?.meta ?? {});
const sumMeta = (payload, key) => takeMetadata(payload).reduce((sum, item) => sum + (Number(item[key]) || 0), 0);
const percentile = (values, fraction) => values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];
const summarize = values => {
  const sorted = [...values].sort((a, b) => a - b);
  return { p50: Number(percentile(sorted, 0.5).toFixed(2)), p95: Number(percentile(sorted, 0.95).toFixed(2)), max: Number(sorted.at(-1).toFixed(2)) };
};
const result = {
  method: 'Disposable managed D1; current tenant migrations; synthetic 20-merchant workload through the compact batch SQL write shape used by recordD1InvoiceBatch. Production databases are queried only for D1 info metadata.',
  productionD1Info: {},
  probe: { status: 'not-run' },
  cleanup: { status: 'not-run' },
};
const probeName = `sayyer-batch-${randomUUID().replaceAll('-', '').slice(0, 18)}`;
const probeConfig = path.join(tempDir, 'wrangler.invoice-batch-probe.toml');
let created = false;
let failure;

async function info(name) {
  try {
    const payload = parseJson(run(['d1', 'info', name, '--remote', '--config', probeConfig, '--json'], `Read D1 info for ${name}`), `D1 info for ${name}`);
    return {
      status: 'measured',
      databaseSizeBytes: finiteNumber(payload?.database_size ?? payload?.file_size),
      readQueries24h: finiteNumber(payload?.read_queries_24h),
      writeQueries24h: finiteNumber(payload?.write_queries_24h),
      rowsRead24h: finiteNumber(payload?.rows_read_24h),
      rowsWritten24h: finiteNumber(payload?.rows_written_24h),
    };
  } catch { return { status: 'unavailable' }; }
}

async function cleanup() {
  if (!created) return { status: 'no-temporary-database-created' };
  const listed = parseJson(run(['d1', 'list', '--json'], 'List D1 databases during cleanup'), 'D1 inventory');
  if (!listed.some(item => item?.name === probeName)) return { status: 'already-absent' };
  run(['d1', 'delete', probeName, '--skip-confirmation'], 'Delete disposable invoice-batch D1');
  const after = parseJson(run(['d1', 'list', '--json'], 'Verify temporary database cleanup'), 'D1 cleanup verification');
  if (after.some(item => item?.name === probeName)) throw new Error('Temporary D1 cleanup verification failed.');
  return { status: 'temporary-database-removed' };
}

function makeBatch({ tenantId, batchNo, baseRevision }) {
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
  if (products.length !== 32 || Buffer.byteLength(payloadJson, 'utf8') > 1_000_000) throw new Error('Synthetic batch did not meet the intended product/payload bounds.');
  const productIdsJson = JSON.stringify(products);
  const deltasJson = JSON.stringify(products.map(productId => ({ productId, delta: deltas.get(productId) || 0 })));
  const writeToken = `capacity-write-${String(batchNo).padStart(8, '0')}`;
  const guard = `AND (SELECT COUNT(*) FROM products WHERE tenant_id = ${sqlString(tenantId)} AND active = 1
      AND product_id IN (SELECT value FROM json_each(${sqlString(productIdsJson)}))) = ${products.length}
    AND NOT EXISTS (SELECT 1 FROM json_each(${sqlString(deltasJson)}) d JOIN products p
      ON p.tenant_id = ${sqlString(tenantId)} AND p.product_id = json_extract(d.value, '$.productId')
      WHERE p.stock_on_hand + CAST(json_extract(d.value, '$.delta') AS INTEGER) < 0)`;
  const statements = [
    `UPDATE tenant_state SET revision = ${baseRevision + 1}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ${sqlString(tenantId)} AND revision = ${baseRevision} ${guard}`,
    `INSERT INTO tenant_batch_write_guards (tenant_id, write_token)
      SELECT ${sqlString(tenantId)}, ${sqlString(writeToken)} WHERE changes() = 1
      ON CONFLICT(tenant_id) DO UPDATE SET write_token = excluded.write_token, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    `UPDATE products SET stock_on_hand = stock_on_hand + CAST((
        SELECT json_extract(delta.value, '$.delta') FROM json_each(${sqlString(deltasJson)}) delta
        WHERE json_extract(delta.value, '$.productId') = products.product_id
      ) AS INTEGER),
      cost_price_minor = COALESCE((SELECT CAST(json_extract(item.value, '$.unitCostMinor') AS INTEGER)
        FROM json_each(${sqlString(payloadJson)}, '$.invoices') inv, json_each(inv.value, '$.items') item
        WHERE json_extract(inv.value, '$.type') = 'purchase'
          AND json_extract(item.value, '$.productId') = products.product_id
        ORDER BY CAST(inv.key AS INTEGER) DESC LIMIT 1), cost_price_minor),
      updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
      WHERE tenant_id = ${sqlString(tenantId)} AND product_id IN (SELECT value FROM json_each(${sqlString(productIdsJson)}))
        AND EXISTS (SELECT 1 FROM tenant_batch_write_guards WHERE tenant_id = ${sqlString(tenantId)} AND write_token = ${sqlString(writeToken)})`,
    `INSERT INTO tenant_invoice_batches
      (tenant_id, batch_id, request_id, request_hash, base_revision, invoice_count, payload_json, payload_bytes)
      SELECT ${sqlString(tenantId)}, ${sqlString(batchId)}, ${sqlString(requestId)}, ${sqlString(String(batchNo).padStart(64, '0'))},
        ${baseRevision}, ${invoices.length}, ${sqlString(payloadJson)}, ${Buffer.byteLength(payloadJson, 'utf8')}
      WHERE EXISTS (SELECT 1 FROM tenant_batch_write_guards WHERE tenant_id = ${sqlString(tenantId)} AND write_token = ${sqlString(writeToken)})`,
  ];
  return { sql: `${statements.join(';')}\n`, invoices: invoices.length, sales: 10, purchases: 10, lines: 60, payloadBytes: Buffer.byteLength(payloadJson, 'utf8') };
}

try {
  const databases = parseJson(run(['d1', 'list', '--json'], 'Read D1 inventory'), 'D1 inventory');
  const controlId = firstId(databases, 'sayyer-control-plane');
  const shardId = firstId(databases, 'sayyer-tenant-shard-primary');
  const shard02Id = firstId(databases, 'sayyer-tenant-shard-02');
  const tempResult = run(['d1', 'create', probeName, '--binding', 'CAPACITY_PROBE_DB'], 'Create disposable D1');
  if (!tempResult) throw new Error('Cloudflare returned no confirmation for temporary D1 creation.');
  created = true;
  const withTemp = parseJson(run(['d1', 'list', '--json'], 'Resolve disposable D1 ID'), 'D1 inventory');
  const tempId = firstId(withTemp, probeName);
  await writeFile(probeConfig, `name = "sayyer-invoice-batch-capacity-probe"\ncompatibility_date = "2026-11-29"\n\n[[d1_databases]]\nbinding = "CONTROL_PLANE_DB"\ndatabase_name = "sayyer-control-plane"\ndatabase_id = "${controlId}"\n\n[[d1_databases]]\nbinding = "TENANT_DATA_DB"\ndatabase_name = "sayyer-tenant-shard-primary"\ndatabase_id = "${shardId}"\n\n[[d1_databases]]\nbinding = "TENANT_DATA_DB_02"\ndatabase_name = "sayyer-tenant-shard-02"\ndatabase_id = "${shard02Id}"\n\n[[d1_databases]]\nbinding = "CAPACITY_PROBE_DB"\ndatabase_name = "${probeName}"\ndatabase_id = "${tempId}"\nmigrations_dir = "${path.join(root, 'database/tenant-shard-migrations')}"\n`, { mode: 0o600 });

  result.productionD1Info = {
    controlPlane: await info('CONTROL_PLANE_DB'),
    tenantShardPrimary: await info('TENANT_DATA_DB'),
    tenantShard02: await info('TENANT_DATA_DB_02'),
  };
  run(['d1', 'migrations', 'apply', 'CAPACITY_PROBE_DB', '--remote', '--config', probeConfig], 'Apply current tenant schema to disposable D1');

  const tenantCount = 20, productCount = 40, batchSize = 20, distinctProductsPerBatch = 32;
  const tenants = Array.from({ length: tenantCount }, (_, index) => `capacity-tenant-${String(index + 1).padStart(4, '0')}`);
  const hardWriteBudget = 50_000, migrationReserveRows = 1_000, targetWorkloadRows = 14_000;
  let setupRowsWritten = 0, workloadRowsWritten = 0, workloadRowsRead = 0;
  const seedTenants = tenants.map(tenant => `(${sqlString(tenant)})`).join(',');
  const seedTenantResult = parseJson(run(['d1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', probeConfig,
    '--command', `INSERT INTO tenant_state (tenant_id) VALUES ${seedTenants};`, '--json'], 'Seed synthetic merchants'), 'Synthetic tenant seed');
  setupRowsWritten += sumMeta(seedTenantResult, 'rows_written');
  const productRows = tenants.flatMap(tenant => Array.from({ length: productCount }, (_, index) =>
    `(${sqlString(tenant)}, ${sqlString(`product-${String(index + 1).padStart(2, '0')}`)}, ${sqlString(`Synthetic product ${index + 1}`)}, 1000, 500, 100000)`));
  for (let offset = 0; offset < productRows.length; offset += 100) {
    const seedProductsResult = parseJson(run(['d1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', probeConfig,
      '--command', `INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand) VALUES ${productRows.slice(offset, offset + 100).join(',')};`, '--json'], 'Seed synthetic products'), 'Synthetic product seed');
    setupRowsWritten += sumMeta(seedProductsResult, 'rows_written');
  }
  if (setupRowsWritten <= 0 || setupRowsWritten + migrationReserveRows >= hardWriteBudget) throw new Error('Synthetic setup did not report safe D1 writes.');

  const tenantRevisions = new Map(tenants.map(tenant => [tenant, 0]));
  const samples = [];
  const batchCount = 400;
  for (let offset = 0; offset < batchCount; offset += 2) {
    const sqlBatches = [];
    for (let i = offset; i < Math.min(offset + 2, batchCount); i += 1) {
      const batchNo = i + 1, tenant = tenants[i % tenantCount];
      const built = makeBatch({ tenantId: tenant, batchNo, baseRevision: tenantRevisions.get(tenant) });
      tenantRevisions.set(tenant, tenantRevisions.get(tenant) + 1);
      sqlBatches.push(built.sql);
    }
    const started = performance.now();
    const payload = parseJson(run(['d1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', probeConfig,
      '--command', sqlBatches.join('\n'), '--json'], 'Execute compact invoice batches'), 'Compact D1 batch execution');
    const elapsedMs = performance.now() - started;
    const rowsWritten = sumMeta(payload, 'rows_written');
    const rowsRead = sumMeta(payload, 'rows_read');
    const dbDurationMs = sumMeta(payload, 'duration');
    if (rowsWritten <= 0) throw new Error('D1 reported no writes for synthetic compact invoice batches.');
    workloadRowsWritten += rowsWritten;
    workloadRowsRead += rowsRead;
    if (setupRowsWritten + workloadRowsWritten + migrationReserveRows + 500 > hardWriteBudget) {
      throw new Error('The disposable D1 probe reached its guarded write ceiling.');
    }
    samples.push({ batches: Math.min(2, batchCount - offset), wallMs: elapsedMs, dbDurationMs, rowsWritten, rowsRead });
  }

  const integrityPayload = parseJson(run(['d1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', probeConfig,
    '--command', `SELECT
      (SELECT COUNT(*) FROM tenant_state) AS syntheticMerchants,
      (SELECT COUNT(*) FROM products) AS products,
      (SELECT COUNT(*) FROM tenant_invoice_batches) AS invoiceBatches,
      (SELECT COALESCE(SUM(invoice_count), 0) FROM tenant_invoice_batches) AS invoices,
      (SELECT SUM(revision) FROM tenant_state) AS revisions,
      (SELECT COUNT(*) FROM sales) AS legacySales,
      (SELECT COUNT(*) FROM purchases) AS legacyPurchases,
      (SELECT COUNT(*) FROM inventory_movements) AS physicalMovements,
      (SELECT COUNT(*) FROM tenant_invoice_voids) AS returns;`, '--json'], 'Verify compact batch rows'), 'Compact D1 integrity');
  const integrity = integrityPayload?.[0]?.results?.[0];
  const expected = { syntheticMerchants: tenantCount, products: tenantCount * productCount, invoiceBatches: batchCount,
    invoices: batchCount * batchSize, revisions: batchCount, legacySales: 0, legacyPurchases: 0, physicalMovements: 0, returns: 0 };
  if (!integrity || Object.entries(expected).some(([key, value]) => Number(integrity[key]) !== value)) {
    throw new Error('Synthetic compact invoice batch integrity verification failed.');
  }

  const measuredRowsPerBatch = workloadRowsWritten / batchCount;
  const measuredRowsPerInvoice = workloadRowsWritten / (batchCount * batchSize);
  const projections = [200, 240, 280, 400].map(invoicesPerMerchantPerDay => ({
    merchants: 1000,
    invoicesPerMerchantPerDay,
    projectedInvoiceBatchesPerDay: 1000 * invoicesPerMerchantPerDay / batchSize,
    measuredRowsWrittenProjectionPerDay: Math.ceil(measuredRowsPerInvoice * 1000 * invoicesPerMerchantPerDay),
    versus100kDailyRows: Number((measuredRowsPerInvoice * 1000 * invoicesPerMerchantPerDay / 100000).toFixed(2)),
  }));
  result.probe = {
    status: workloadRowsWritten >= targetWorkloadRows ? 'passed' : 'below-target',
    syntheticMerchants: tenantCount,
    invoicesPerSyntheticMerchant: batchCount * batchSize / tenantCount,
    invoicesPerBatch: batchSize,
    invoiceLinesPerInvoice: 3,
    distinctProductsPerBatch: distinctProductsPerBatch,
    catalogProductsPerMerchant: productCount,
    salePurchaseMixPerBatch: '10 sales + 10 purchases',
    compactBatchesExecuted: batchCount,
    integrity,
    setupRowsWrittenReportedByD1: setupRowsWritten,
    compactWorkloadRowsWrittenReportedByD1: workloadRowsWritten,
    compactWorkloadRowsReadReportedByD1: workloadRowsRead,
    measuredRowsWrittenPerBatch: Number(measuredRowsPerBatch.toFixed(3)),
    measuredRowsWrittenPerInvoice: Number(measuredRowsPerInvoice.toFixed(4)),
    targetWorkloadRowsWritten: targetWorkloadRows,
    hardTotalRowsWrittenBudget: hardWriteBudget,
    migrationReserveRows,
    projectionScenarios: projections,
    requestLatencyMsForTwoBatchCalls: summarize(samples.map(sample => sample.wallMs)),
    d1ReportedDurationMsForTwoBatchCalls: summarize(samples.map(sample => sample.dbDurationMs)),
    observedRowsWrittenPerTwoBatchCall: Number((workloadRowsWritten / samples.length).toFixed(2)),
    measurementRequests: samples.length,
    methodNote: 'Measurements are Cloudflare D1 execution metadata from a disposable managed database running the compact revision guard, write guard, one bulk stock update, and immutable batch insert for each synthetic 20-invoice transaction. The 40-product catalog is touched at 32 distinct products per batch; every invoice has 3 lines. Projections scale only these measured invoice writes and exclude all other application/account writes.',
    caveat: 'This is sequential synthetic D1 SQL matching the application write shape, not requests through the production Worker, simultaneous merchants, or a guarantee of plan quota. Production D1 info metadata is reported separately; no production rows were changed.',
  };
} catch (error) {
  failure = error instanceof Error ? error.message : 'Managed D1 invoice-batch probe failed.';
} finally {
  try { result.cleanup = await cleanup(); }
  catch { result.cleanup = { status: 'failed-verification', actionRequired: `Check for isolated database ${probeName}` }; failure ??= 'Temporary D1 cleanup could not be verified.'; }
  await rm(tempDir, { recursive: true, force: true });
}

const serialized = JSON.stringify(result, null, 2);
console.log(serialized);
if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Managed D1 invoice-batch capacity probe\n\n\`\`\`json\n${serialized}\n\`\`\`\n`, { mode: 0o600 });
if (failure) {
  console.error(`::error::${failure}`);
  process.exitCode = 1;
} else if (result.cleanup.status !== 'temporary-database-removed' && result.cleanup.status !== 'already-absent') {
  console.error('::error::Temporary D1 cleanup could not be confirmed.');
  process.exitCode = 1;
} else {
  console.log(`::notice title=Managed D1 invoice-batch probe::${JSON.stringify({ probe: result.probe, cleanup: result.cleanup })}`);
}
