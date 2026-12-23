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
const tempDir = path.join(tmpdir(), `sayyer-d1-capacity-${randomUUID()}`);
await mkdir(tempDir, { recursive: true, mode: 0o700 });

const run = (command, args, label, options = {}) => {
  const result = spawnSync(command, args, {
    cwd: root,
    env: process.env,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    ...options,
  });
  if (result.error || result.status !== 0) throw new Error(`${label} failed; raw output was withheld.`);
  return result.stdout;
};
const wrangler = (args, label) => run('npx', ['--yes', 'wrangler@4.173.1', ...args], label);
const parseJson = (text, label) => {
  try { return JSON.parse(text); } catch { throw new Error(`${label} returned invalid JSON.`); }
};
const firstResult = payload => payload?.[0]?.results?.[0] ?? null;
const finiteNumber = value => Number.isFinite(Number(value)) ? Number(value) : null;
const safeLabel = value => typeof value === 'string'
  ? value.replace(/[^\p{L}\p{N} ._+-]/gu, '').slice(0, 60)
  : null;
const report = {
  production: {},
  accountPlan: { status: 'unavailable' },
  anonymizedMerchantActivity7d: { status: 'not-run' },
  syntheticProbe: { status: 'not-run' },
  cleanup: { status: 'not-run' },
};
const generatedProductionConfig = path.join(tempDir, 'wrangler.production.readonly.toml');
const dbName = `sayyer-capacity-${randomUUID().replaceAll('-', '').slice(0, 20)}`;
let created = false;
let failure;

async function getPlan() {
  try {
    const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/subscriptions`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      return { status: 'unavailable', httpStatus: response.status };
    }
    const payload = await response.json();
    const subscriptions = Array.isArray(payload?.result) ? payload.result : [];
    const plans = subscriptions.map(subscription => ({
      plan: safeLabel(subscription?.rate_plan?.public_name
        ?? subscription?.rate_plan?.name
        ?? subscription?.rate_plan?.id
        ?? subscription?.app?.name),
      state: safeLabel(subscription?.state),
      frequency: safeLabel(subscription?.frequency),
      price: finiteNumber(subscription?.rate_plan?.price ?? subscription?.price),
      currency: safeLabel(subscription?.rate_plan?.currency ?? subscription?.currency),
    })).filter(item => item.plan || item.state || item.price !== null);
    return plans.length ? { status: 'available', plans } : { status: 'no-plan-details-returned' };
  } catch {
    return { status: 'unavailable' };
  }
}

async function resolveProductionD1Config() {
  const databases = parseJson(wrangler(['d1', 'list', '--json'], 'Read D1 inventory'), 'D1 inventory');
  const lookup = name => {
    const matches = databases.filter(database => database?.name === name);
    const id = matches.length === 1 ? (matches[0].uuid ?? matches[0].database_id) : null;
    if (typeof id !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(id)) {
      throw new Error(`Existing production D1 ${name} was not uniquely resolved; no production resource was created.`);
    }
    return id;
  };
  const controlId = lookup('sayyer-control-plane');
  const tenantId = lookup('sayyer-tenant-shard-primary');
  const tenantId02 = lookup('sayyer-tenant-shard-02');
  await writeFile(generatedProductionConfig, `name = "sayyer-capacity-readonly"
compatibility_date = "2026-11-29"
[[d1_databases]]
binding = "CONTROL_PLANE_DB"
database_name = "sayyer-control-plane"
database_id = "${controlId}"
migrations_dir = "${path.join(root, 'database/control-plane-migrations')}"
[[d1_databases]]
binding = "TENANT_DATA_DB"
database_name = "sayyer-tenant-shard-primary"
database_id = "${tenantId}"
migrations_dir = "${path.join(root, 'database/tenant-shard-migrations')}"
[[d1_databases]]
binding = "TENANT_DATA_DB_02"
database_name = "sayyer-tenant-shard-02"
database_id = "${tenantId02}"
migrations_dir = "${path.join(root, 'database/tenant-shard-migrations')}"
`, { mode: 0o600 });
}

async function infoForProductionDatabase(name, configPath) {
  try {
    const payload = parseJson(wrangler([
      'd1', 'info', name, '--config', configPath, '--json',
    ], `Read-only D1 info for ${name}`), `D1 info for ${name}`);
    return {
      status: 'measured',
      databaseSizeBytes: finiteNumber(payload?.database_size ?? payload?.file_size),
      readQueries24h: finiteNumber(payload?.read_queries_24h),
      writeQueries24h: finiteNumber(payload?.write_queries_24h),
      rowsRead24h: finiteNumber(payload?.rows_read_24h),
      rowsWritten24h: finiteNumber(payload?.rows_written_24h),
    };
  } catch {
    return { status: 'unavailable' };
  }
}

function readOnlyMerchantActivityQuery(dayRows, merchantLimit = 200, perTableDailyCap = 51) {
  const daysSql = dayRows.map(([day, nextDay]) => `(${sqlString(day)}, ${sqlString(nextDay)})`).join(',');
  return `WITH days(day, nextDay) AS (VALUES ${daysSql}),
    selected_tenants AS (SELECT tenant_id FROM tenant_state ORDER BY tenant_id LIMIT ${merchantLimit}),
    merchant_days AS (
      SELECT t.tenant_id, d.day,
        (SELECT COUNT(*) FROM (SELECT 1 FROM sales s
          WHERE s.tenant_id = t.tenant_id AND s.status = 'completed'
            AND s.occurred_at >= (d.day || 'T00:00:00.000Z')
            AND s.occurred_at < (d.nextDay || 'T00:00:00.000Z')
          LIMIT ${perTableDailyCap})) AS salesCount,
        (SELECT COUNT(*) FROM (SELECT 1 FROM purchases p
          WHERE p.tenant_id = t.tenant_id AND p.status = 'received'
            AND p.occurred_at >= (d.day || 'T00:00:00.000Z')
            AND p.occurred_at < (d.nextDay || 'T00:00:00.000Z')
          LIMIT ${perTableDailyCap})) AS purchaseCount
      FROM selected_tenants t CROSS JOIN days d
    ), activity AS (
      SELECT tenant_id, day, salesCount + purchaseCount AS operations,
        salesCount >= ${perTableDailyCap} OR purchaseCount >= ${perTableDailyCap} AS capped
      FROM merchant_days
    )
  SELECT COUNT(*) AS activeMerchantDays,
    COALESCE(SUM(operations), 0) AS boundedBusinessOperations,
    COALESCE(MAX(operations), 0) AS maxBoundedOperationsPerMerchantDay,
    ROUND(COALESCE(AVG(operations), 0), 2) AS avgOperationsPerActiveMerchantDay,
    COALESCE(SUM(CASE WHEN operations = 1 THEN 1 ELSE 0 END), 0) AS merchantDaysOne,
    COALESCE(SUM(CASE WHEN operations BETWEEN 2 AND 5 THEN 1 ELSE 0 END), 0) AS merchantDaysTwoToFive,
    COALESCE(SUM(CASE WHEN operations BETWEEN 6 AND 10 THEN 1 ELSE 0 END), 0) AS merchantDaysSixToTen,
    COALESCE(SUM(CASE WHEN operations BETWEEN 11 AND 20 THEN 1 ELSE 0 END), 0) AS merchantDaysElevenToTwenty,
    COALESCE(SUM(CASE WHEN operations BETWEEN 21 AND 50 THEN 1 ELSE 0 END), 0) AS merchantDaysTwentyOneToFifty,
    COALESCE(SUM(CASE WHEN operations > 50 THEN 1 ELSE 0 END), 0) AS merchantDaysOverFifty,
    COALESCE(SUM(CASE WHEN capped THEN 1 ELSE 0 END), 0) AS cappedMerchantDays
  FROM activity WHERE operations > 0;`;
}

function sqlString(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

function buildOperationSql({ tenantId, operationId, type, lineCount, productPrefix }) {
  const occurredAt = '2026-11-29T12:00:00.000Z';
  const productIds = Array.from({ length: lineCount }, (_, index) => `${productPrefix}${String(index + 1).padStart(2, '0')}`);
  const lineRows = productIds.map((productId, index) => type === 'sale'
    ? `(${sqlString(tenantId)}, ${sqlString(operationId)}, ${index}, ${sqlString(productId)}, ${sqlString(`Synthetic item ${index + 1}`)}, 1, 1000, 500)`
    : `(${sqlString(tenantId)}, ${sqlString(operationId)}, ${index}, ${sqlString(productId)}, ${sqlString(`Synthetic item ${index + 1}`)}, 1, 500)`);
  const movementRows = productIds.map((productId, index) => {
    const movementId = `${operationId}-movement-${String(index + 1).padStart(2, '0')}`;
    const delta = type === 'sale' ? -1 : 1;
    return `(${sqlString(tenantId)}, ${sqlString(movementId)}, ${sqlString(productId)}, ${delta}, ${sqlString(type)}, ${sqlString(operationId)}, 'capacity-probe', ${sqlString(occurredAt)})`;
  });
  const stockDelta = type === 'sale' ? -1 : 1;
  const statements = type === 'sale' ? [
    `INSERT INTO sales (tenant_id, sale_id, occurred_at, created_by, idempotency_key)
      VALUES (${sqlString(tenantId)}, ${sqlString(operationId)}, ${sqlString(occurredAt)}, 'capacity-probe', ${sqlString(`idempotency-${operationId}`)})`,
    `INSERT INTO sale_items (tenant_id, sale_id, line_number, product_id, product_name_snapshot, quantity, unit_price_minor, unit_cost_minor)
      VALUES ${lineRows.join(',')}`,
    `UPDATE products SET stock_on_hand = stock_on_hand + (${stockDelta})
      WHERE tenant_id = ${sqlString(tenantId)} AND product_id IN (${productIds.map(sqlString).join(',')})`,
    `INSERT INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      VALUES ${movementRows.join(',')}`,
    `UPDATE tenant_state SET revision = revision + 1 WHERE tenant_id = ${sqlString(tenantId)}`,
    `INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id, occurred_at)
      VALUES (${sqlString(tenantId)}, ${sqlString(`${operationId}-audit`)}, 'capacity-probe', 'sale.created', ${sqlString(`request-${operationId}`)}, ${sqlString(occurredAt)})`,
  ] : [
    `INSERT INTO purchases (tenant_id, purchase_id, supplier_name, occurred_at, created_by, idempotency_key)
      VALUES (${sqlString(tenantId)}, ${sqlString(operationId)}, 'Synthetic supplier', ${sqlString(occurredAt)}, 'capacity-probe', ${sqlString(`idempotency-${operationId}`)})`,
    `INSERT INTO purchase_items (tenant_id, purchase_id, line_number, product_id, product_name_snapshot, quantity, unit_cost_minor)
      VALUES ${lineRows.join(',')}`,
    `UPDATE products SET stock_on_hand = stock_on_hand + (${stockDelta})
      WHERE tenant_id = ${sqlString(tenantId)} AND product_id IN (${productIds.map(sqlString).join(',')})`,
    `INSERT INTO inventory_movements (tenant_id, movement_id, product_id, quantity_delta, reason, source_id, actor_id, occurred_at)
      VALUES ${movementRows.join(',')}`,
    `UPDATE tenant_state SET revision = revision + 1 WHERE tenant_id = ${sqlString(tenantId)}`,
    `INSERT INTO tenant_audit_events (tenant_id, event_id, actor_id, action, request_id, occurred_at)
      VALUES (${sqlString(tenantId)}, ${sqlString(`${operationId}-audit`)}, 'capacity-probe', 'purchase.created', ${sqlString(`request-${operationId}`)}, ${sqlString(occurredAt)})`,
  ];
  return `${statements.join(';')};`;
}

async function cleanupTemporaryDatabase() {
  if (!created) return { status: 'no-temporary-database-created' };
  const list = parseJson(wrangler(['d1', 'list', '--json'], 'List temporary D1 resources during cleanup'), 'D1 cleanup listing');
  if (!list.some(database => database?.name === dbName)) return { status: 'already-absent' };
  run('npx', ['--yes', 'wrangler@4.173.1', 'd1', 'delete', dbName, '--skip-confirmation'], 'Delete isolated capacity D1');
  const afterDelete = parseJson(wrangler(['d1', 'list', '--json'], 'Verify temporary D1 cleanup'), 'D1 cleanup verification');
  if (afterDelete.some(database => database?.name === dbName)) throw new Error('Temporary D1 cleanup verification failed.');
  return { status: 'temporary-database-removed' };
}

try {
  process.chdir(root);
  await resolveProductionD1Config();
  report.accountPlan = await getPlan();
  report.production.controlPlane = await infoForProductionDatabase('CONTROL_PLANE_DB', generatedProductionConfig);
  report.production.tenantShard = await infoForProductionDatabase('TENANT_DATA_DB', generatedProductionConfig);
  report.production.tenantShard02 = await infoForProductionDatabase('TENANT_DATA_DB_02', generatedProductionConfig);

  const readShardTenantCount = binding => {
    const payload = parseJson(wrangler([
      'd1', 'execute', binding, '--remote', '--config', generatedProductionConfig,
      '--command', 'SELECT COUNT(*) AS tenantCount FROM (SELECT 1 FROM tenant_state LIMIT 201);', '--json',
    ], `Read tenant count for ${binding}`), `${binding} tenant-count query`);
    return finiteNumber(firstResult(payload)?.tenantCount);
  };
  const shardTenantCounts = [
    { binding: 'TENANT_DATA_DB', tenantCount: readShardTenantCount('TENANT_DATA_DB') },
    { binding: 'TENANT_DATA_DB_02', tenantCount: readShardTenantCount('TENANT_DATA_DB_02') },
  ];
  const productionTenantCount = shardTenantCounts.every(item => item.tenantCount !== null)
    ? shardTenantCounts.reduce((sum, item) => sum + item.tenantCount, 0)
    : null;
  const merchantLimit = 200;
  if (productionTenantCount !== null && productionTenantCount <= merchantLimit) {
    const today = new Date();
    const dayRows = Array.from({ length: 7 }, (_, index) => {
      const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 6 + index));
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
    });
    const perShard = [];
    for (const shard of shardTenantCounts) {
      const activityPayload = parseJson(wrangler([
        'd1', 'execute', shard.binding, '--remote', '--config', generatedProductionConfig,
        '--command', readOnlyMerchantActivityQuery(dayRows, merchantLimit), '--json',
      ], `Read-only activity aggregate for ${shard.binding}`), `${shard.binding} activity aggregate`);
      const activity = firstResult(activityPayload);
      if (!activity) throw new Error(`Anonymized activity query for ${shard.binding} returned no result.`);
      perShard.push({ binding: shard.binding, tenantCount: shard.tenantCount, activity });
    }
    report.anonymizedMerchantActivity7d = {
      status: 'measured-per-shard',
      totalTenantCount: productionTenantCount,
      merchantLimit,
      perTablePerMerchantDayCap: 50,
      capMeaning: 'Counts are capped at 50 sales and 50 received purchases per merchant-day; cappedMerchantDays identifies affected days.',
      windowUtcDays: dayRows.map(([day]) => day),
      shards: perShard,
    };
  } else {
    report.anonymizedMerchantActivity7d = {
      status: 'skipped-to-bound-read-cost',
      reason: productionTenantCount === null ? 'tenant-count-unavailable' : 'more-than-200-tenants',
      tenantCountAtMost: productionTenantCount,
      shardTenantCounts,
    };
  }

  created = true;
  const createOutput = wrangler(['d1', 'create', dbName, '--binding', 'CAPACITY_PROBE_DB'], 'Create isolated synthetic D1');
  if (!createOutput) throw new Error('Cloudflare returned no confirmation for the isolated D1 creation.');
  const databases = parseJson(wrangler(['d1', 'list', '--json'], 'Find isolated synthetic D1'), 'D1 list');
  const matches = databases.filter(database => database?.name === dbName);
  const databaseId = matches.length === 1 ? (matches[0].uuid ?? matches[0].database_id) : null;
  if (typeof databaseId !== 'string' || !/^[0-9a-f-]{32,36}$/iu.test(databaseId)) {
    throw new Error('Could not uniquely identify the isolated synthetic D1.');
  }

  const configPath = path.join(tempDir, 'wrangler.capacity.toml');
  await writeFile(configPath, `name = "sayyer-capacity-probe"
compatibility_date = "2026-11-29"
[[d1_databases]]
binding = "CAPACITY_PROBE_DB"
database_name = "${dbName}"
database_id = "${databaseId}"
migrations_dir = "${path.join(root, 'database/tenant-shard-migrations')}"
`, { mode: 0o600 });
  run('npx', [
    '--yes', 'wrangler@4.173.1', 'd1', 'migrations', 'apply', 'CAPACITY_PROBE_DB',
    '--remote', '--config', configPath, '--force',
  ], 'Apply tenant schema to isolated synthetic D1');

  const tenantCount = 20;
  const tenantIds = Array.from({ length: tenantCount }, (_, i) => `capacity-tenant-${String(i + 1).padStart(4, '0')}`);
  const hardWriteBudget = 50_000;
  const migrationWriteReserve = 1_000;
  const targetReportedWrites = 40_000;
  const maxOperations = 1_000;
  const measurements = [];
  const expected = { sales: 0, purchases: 0, saleLines: 0, purchaseLines: 0, movements: 0, logicalRowWrites: 0 };
  let operationNumber = 0;
  let totalRowsWritten = 0;
  let totalRowsRead = 0;

  const executeAndCountWrites = (sql, label) => {
    const payload = parseJson(wrangler([
      'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
      '--command', sql, '--json',
    ], label), label);
    const metadata = payload.map(result => result?.meta ?? {});
    const rowsWritten = metadata.reduce((sum, item) => sum + (Number(item.rows_written) || 0), 0);
    const rowsRead = metadata.reduce((sum, item) => sum + (Number(item.rows_read) || 0), 0);
    if (rowsWritten <= 0) throw new Error(`${label} reported no D1 writes.`);
    totalRowsWritten += rowsWritten;
    totalRowsRead += rowsRead;
    if (totalRowsWritten + migrationWriteReserve >= hardWriteBudget) {
      throw new Error('D1 setup reached the reserved write-budget boundary; the temporary database will be deleted.');
    }
    return { rowsWritten, rowsRead };
  };

  const tenantValues = tenantIds.map(id => `(${sqlString(id)})`).join(',');
  executeAndCountWrites(`INSERT INTO tenant_state (tenant_id) VALUES ${tenantValues};`, 'Seed synthetic merchant tenants');
  const productValues = tenantIds.flatMap(tenantId => Array.from({ length: 40 }, (_, i) => {
    const productId = `product-${String(i + 1).padStart(2, '0')}`;
    return `(${sqlString(tenantId)}, ${sqlString(productId)}, ${sqlString(`Synthetic product ${i + 1}`)}, 1000, 500, 100000)`;
  })).join(',');
  executeAndCountWrites(
    `INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand) VALUES ${productValues};`,
    'Seed synthetic product catalog',
  );

  function nextOperation() {
    operationNumber += 1;
    const heavy = operationNumber % 10 === 0;
    const type = heavy ? 'sale' : (operationNumber % 2 === 0 ? 'purchase' : 'sale');
    const lines = heavy ? 40 : 3;
    const tenantId = tenantIds[(operationNumber - 1) % tenantCount];
    const operationId = `capacity-${type}-${String(operationNumber).padStart(5, '0')}`;
    if (type === 'sale') {
      expected.sales += 1;
      expected.saleLines += lines;
    } else {
      expected.purchases += 1;
      expected.purchaseLines += lines;
    }
    expected.movements += lines;
    expected.logicalRowWrites += (3 * lines) + 3;
    return {
      type,
      lines,
      sql: buildOperationSql({ tenantId, operationId, type, lineCount: lines, productPrefix: 'product-' }),
    };
  }

  while (totalRowsWritten < targetReportedWrites && operationNumber < maxOperations) {
    // Three-operation batches reduce CLI overhead during the ramp. The final
    // stretch is single-operation and leaves a 500-row transaction margin,
    // plus the separate migration reserve, below the 50,000-row hard ceiling.
    const safetyMargin = 500;
    if (totalRowsWritten + migrationWriteReserve + safetyMargin >= hardWriteBudget) break;
    const batchSize = totalRowsWritten < 30_000 ? 3 : 1;
    const batch = Array.from({ length: Math.min(batchSize, maxOperations - operationNumber) }, nextOperation);
    const started = performance.now();
    const payload = parseJson(wrangler([
      'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
      '--command', batch.map(operation => operation.sql).join('\n'), '--json',
    ], 'Execute capped synthetic managed-D1 batch'), 'Synthetic D1 query');
    const wallMs = performance.now() - started;
    const metadata = payload.map(result => result?.meta ?? {});
    const dbDurationMs = metadata.reduce((sum, item) => sum + (Number(item.duration) || 0), 0);
    const rowsWritten = metadata.reduce((sum, item) => sum + (Number(item.rows_written) || 0), 0);
    const rowsRead = metadata.reduce((sum, item) => sum + (Number(item.rows_read) || 0), 0);
    if (rowsWritten <= 0) throw new Error('D1 reported no writes for a synthetic batch; stopping the load ramp.');
    totalRowsWritten += rowsWritten;
    totalRowsRead += rowsRead;
    if (totalRowsWritten + migrationWriteReserve > hardWriteBudget) {
      throw new Error('The synthetic probe exceeded its reserved D1-reported write budget; temporary data will be deleted.');
    }
    measurements.push({
      operations: batch.length,
      heavy40LineOperations: batch.filter(operation => operation.lines === 40).length,
      wallMs,
      dbDurationMs,
      rowsWritten,
      rowsRead,
    });
  }

  const percentile = (values, fraction) => values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];
  const summarizeBatches = subset => {
    const wall = subset.map(item => item.wallMs).sort((a, b) => a - b);
    const db = subset.map(item => item.dbDurationMs).sort((a, b) => a - b);
    const elapsedMs = subset.reduce((sum, item) => sum + item.wallMs, 0);
    const operations = subset.reduce((sum, item) => sum + item.operations, 0);
    return {
      batches: subset.length,
      operations,
      wallTimePerBatchMs: {
        p50: Number(percentile(wall, 0.50).toFixed(2)),
        p95: Number(percentile(wall, 0.95).toFixed(2)),
        max: Number(wall.at(-1).toFixed(2)),
      },
      d1ReportedDurationPerBatchMs: {
        p50: Number(percentile(db, 0.50).toFixed(2)),
        p95: Number(percentile(db, 0.95).toFixed(2)),
        max: Number(db.at(-1).toFixed(2)),
      },
      operationsPerSecondIncludingCli: Number((operations / (elapsedMs / 1000)).toFixed(2)),
    };
  };
  const verified = parseJson(wrangler([
    'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
    '--command', `SELECT
      (SELECT COUNT(*) FROM tenant_state) AS syntheticMerchants,
      (SELECT COUNT(*) FROM sales) AS sales,
      (SELECT COUNT(*) FROM purchases) AS purchases,
      (SELECT COUNT(*) FROM sale_items) AS saleLines,
      (SELECT COUNT(*) FROM purchase_items) AS purchaseLines,
      (SELECT COUNT(*) FROM inventory_movements) AS movements,
      (SELECT SUM(revision) FROM tenant_state) AS revisions;`, '--json',
  ], 'Verify synthetic managed D1 results'), 'Synthetic D1 verification');
  const row = firstResult(verified);
  if (!row || Number(row.syntheticMerchants) !== tenantCount
    || Number(row.sales) !== expected.sales || Number(row.purchases) !== expected.purchases
    || Number(row.saleLines) !== expected.saleLines || Number(row.purchaseLines) !== expected.purchaseLines
    || Number(row.movements) !== expected.movements
    || Number(row.revisions) !== expected.sales + expected.purchases) {
    throw new Error('Synthetic D1 integrity verification failed; result values were withheld.');
  }
  let finalDatabaseSizeBytes = null;
  try {
    const databaseInfo = parseJson(wrangler([
      'd1', 'info', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath, '--json',
    ], 'Read isolated synthetic D1 size and usage'), 'Synthetic D1 info');
    finalDatabaseSizeBytes = finiteNumber(databaseInfo?.database_size ?? databaseInfo?.file_size);
  } catch {
    // The D1 info/analytics endpoint may lag a newly created database; write-path
    // durations and operation counts are already measured directly per request.
  }
  const operationsCompleted = expected.sales + expected.purchases;
  report.syntheticProbe = {
    status: totalRowsWritten >= targetReportedWrites
      ? 'passed'
      : operationNumber >= maxOperations ? 'stopped-at-operation-limit' : 'stopped-at-safety-margin',
    syntheticMerchants: tenantCount,
    operationsCompleted,
    operationsLimit: maxOperations,
    ordinary3LineOperations: operationsCompleted - Math.floor(operationsCompleted / 10),
    heavy40LineOperations: Math.floor(operationsCompleted / 10),
    verified: row,
    rowsWrittenReportedByD1: totalRowsWritten,
    rowsWrittenConservativeUpperBound: totalRowsWritten + migrationWriteReserve + 500,
    migrationWriteReserveRows: migrationWriteReserve,
    finalBatchSafetyMarginRows: 500,
    hardRowsWrittenBudget: hardWriteBudget,
    targetRowsWritten: targetReportedWrites,
    rowsReadReportedByD1: totalRowsRead,
    expectedLogicalRowWrites: expected.logicalRowWrites,
    batchLatency: summarizeBatches(measurements),
    finalDatabaseSizeBytes,
    method: 'Synthetic tenant/product setup plus sequential transaction-shaped sale/purchase batches on a temporary managed D1 database. D1-reported row-write metadata is accumulated for synthetic setup and workload executes; the migration execute is not separately metered, so 1,000 rows are reserved for migration bookkeeping, with a further 500-row margin preventing another batch near the ceiling.',
    caveat: 'Wall time includes CLI and network overhead; this is not Worker endpoint latency, concurrent load, or a production capacity guarantee.',
  };
} catch (error) {
  failure = error instanceof Error ? error.message : 'Managed D1 capacity probe failed.';
} finally {
  try {
    report.cleanup = await cleanupTemporaryDatabase();
  } catch {
    report.cleanup = { status: 'failed-verification', actionRequired: `Check for isolated database ${dbName}` };
    failure ??= 'Temporary D1 cleanup could not be verified.';
  }
  await rm(tempDir, { recursive: true, force: true });
  await rm(generatedProductionConfig, { force: true });
}

const serializedReport = JSON.stringify(report, null, 2);
console.log(serializedReport);
if (process.env.GITHUB_STEP_SUMMARY) {
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Sayyer managed D1 capacity probe\n\n\`\`\`json\n${serializedReport}\n\`\`\`\n`, { mode: 0o600 });
}
if (!failure) {
  const brief = {
    production: report.production,
    accountPlan: report.accountPlan,
    anonymizedMerchantActivity7d: report.anonymizedMerchantActivity7d,
    syntheticProbe: report.syntheticProbe,
    cleanup: report.cleanup,
  };
  console.log(`::notice title=Managed D1 probe summary::${JSON.stringify(brief)}`);
} else {
  console.error(`::error::${failure}`);
  process.exitCode = 1;
}
