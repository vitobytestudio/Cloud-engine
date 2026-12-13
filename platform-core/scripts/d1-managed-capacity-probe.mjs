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

  const tenantCountPayload = parseJson(wrangler([
    'd1', 'execute', 'TENANT_DATA_DB', '--remote', '--config', generatedProductionConfig,
    '--command', 'SELECT COUNT(*) AS tenantCount FROM (SELECT 1 FROM tenant_state LIMIT 201);', '--json',
  ], 'Read tenant count for bounded aggregate'), 'Tenant-count query');
  const productionTenantCount = finiteNumber(firstResult(tenantCountPayload)?.tenantCount);
  const merchantLimit = 200;
  if (productionTenantCount !== null && productionTenantCount <= merchantLimit) {
    const today = new Date();
    const dayRows = Array.from({ length: 7 }, (_, index) => {
      const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - 6 + index));
      const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
      return [start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)];
    });
    const activityPayload = parseJson(wrangler([
      'd1', 'execute', 'TENANT_DATA_DB', '--remote', '--config', generatedProductionConfig,
      '--command', readOnlyMerchantActivityQuery(dayRows, merchantLimit), '--json',
    ], 'Read-only anonymized seven-day merchant activity aggregate'), 'Production activity aggregate');
    const activity = firstResult(activityPayload);
    if (!activity) throw new Error('Anonymized production activity query returned no result.');
    report.anonymizedMerchantActivity7d = {
      status: 'measured',
      tenantCount: productionTenantCount,
      merchantLimit,
      perTablePerMerchantDayCap: 50,
      capMeaning: 'Counts are capped at 50 sales and 50 received purchases per merchant-day; cappedMerchantDays identifies affected days.',
      windowUtcDays: dayRows.map(([day]) => day),
      ...activity,
    };
  } else {
    report.anonymizedMerchantActivity7d = {
      status: 'skipped-to-bound-read-cost',
      reason: productionTenantCount === null ? 'tenant-count-unavailable' : 'more-than-200-tenants',
      tenantCountAtMost: productionTenantCount,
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
  const tenantValues = tenantIds.map(id => `(${sqlString(id)})`).join(',');
  run('npx', [
    '--yes', 'wrangler@4.173.1', 'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
    '--command', `INSERT INTO tenant_state (tenant_id) VALUES ${tenantValues};`, '--yes',
  ], 'Seed synthetic merchant tenants');
  const productValues = tenantIds.flatMap(tenantId => Array.from({ length: 40 }, (_, i) => {
    const productId = `product-${String(i + 1).padStart(2, '0')}`;
    return `(${sqlString(tenantId)}, ${sqlString(productId)}, ${sqlString(`Synthetic product ${i + 1}`)}, 1000, 500, 100000)`;
  })).join(',');
  run('npx', [
    '--yes', 'wrangler@4.173.1', 'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
    '--command', `INSERT INTO products (tenant_id, product_id, name, retail_price_minor, cost_price_minor, stock_on_hand) VALUES ${productValues};`, '--yes',
  ], 'Seed synthetic product catalog');

  const samples = [];
  let operationNumber = 0;
  const addSample = (tenantIndex, type, lines) => {
    operationNumber += 1;
    const tenantId = tenantIds[tenantIndex];
    const prefix = `sample-${String(operationNumber).padStart(3, '0')}-`;
    return { tenantId, type, lines, sql: buildOperationSql({
      tenantId,
      operationId: `${prefix}${type}-${String(operationNumber).padStart(3, '0')}`,
      type,
      lineCount: lines,
      productPrefix: 'product-',
    }) };
  };
  for (let i = 0; i < 20; i += 1) samples.push(addSample(i, i % 2 === 0 ? 'sale' : 'purchase', 3));
  for (let i = 0; i < 5; i += 1) samples.push(addSample(i, 'sale', 40));

  const measurements = [];
  let totalRowsWritten = 0;
  let totalRowsRead = 0;
  for (const sample of samples) {
    const started = performance.now();
    const payload = parseJson(wrangler([
      'd1', 'execute', 'CAPACITY_PROBE_DB', '--remote', '--config', configPath,
      '--command', sample.sql, '--json',
    ], 'Execute synthetic transaction-shaped D1 batch'), 'Synthetic D1 query');
    const wallMs = performance.now() - started;
    const metadata = payload.map(result => result?.meta ?? {});
    const dbDurationMs = metadata.reduce((sum, item) => sum + (Number(item.duration) || 0), 0);
    const rowsWritten = metadata.reduce((sum, item) => sum + (Number(item.rows_written) || 0), 0);
    const rowsRead = metadata.reduce((sum, item) => sum + (Number(item.rows_read) || 0), 0);
    totalRowsWritten += rowsWritten;
    totalRowsRead += rowsRead;
    measurements.push({ type: sample.type, lines: sample.lines, wallMs, dbDurationMs, rowsWritten, rowsRead });
  }

  const percentile = (values, fraction) => values[Math.min(values.length - 1, Math.ceil(values.length * fraction) - 1)];
  const summaries = (subset) => {
    const wall = subset.map(item => item.wallMs).sort((a, b) => a - b);
    const db = subset.map(item => item.dbDurationMs).sort((a, b) => a - b);
    return {
      samples: subset.length,
      wallLatencyMs: {
        p50: Number(percentile(wall, 0.50).toFixed(2)),
        p95: Number(percentile(wall, 0.95).toFixed(2)),
        max: Number(wall.at(-1).toFixed(2)),
      },
      d1ReportedDurationMs: {
        p50: Number(percentile(db, 0.50).toFixed(2)),
        p95: Number(percentile(db, 0.95).toFixed(2)),
        max: Number(db.at(-1).toFixed(2)),
      },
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
    || Number(row.sales) !== 15 || Number(row.purchases) !== 10
    || Number(row.saleLines) !== 230 || Number(row.purchaseLines) !== 30
    || Number(row.movements) !== 260 || Number(row.revisions) !== samples.length) {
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
  report.syntheticProbe = {
    status: 'passed',
    syntheticMerchants: tenantCount,
    sampledOperations: samples.length,
    ordinary3LineSamples: measurements.filter(item => item.lines === 3).length,
    heavy40LineSamples: measurements.filter(item => item.lines === 40).length,
    verified: row,
    rowsWrittenReportedByD1: totalRowsWritten,
    rowsReadReportedByD1: totalRowsRead,
    ordinary3Line: summaries(measurements.filter(item => item.lines === 3)),
    heavy40Line: summaries(measurements.filter(item => item.lines === 40)),
    finalDatabaseSizeBytes,
    scenarioProjection: {
      syntheticMerchants: 20,
      operationsPerMerchantPerDay: 20,
      mix: '90% 3-line operations, 10% 40-line operations',
      estimatedLogicalRowWritesPerMerchantPerDay: 462,
      estimatedLogicalRowWritesFor20MerchantsPerDay: 9240,
      note: 'Projection from the application write-path formula (3 × line count + 3); a scenario assumption, not observed merchant demand or a quota guarantee.',
    },
    caveat: 'Sequential Wrangler-to-D1 round trips with transaction-shaped multi-statement SQL. Wall time includes CLI and network overhead; this is not Worker endpoint latency, concurrent load, or a production capacity guarantee.',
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
