import { appendFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { classifyD1WriteBudget, D1_WRITE_DAILY_LIMIT, D1_WRITE_PAUSE_THRESHOLD, D1_WRITE_ROUTE_THRESHOLD } from '../database/d1-write-budget.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
  throw new Error('Cloudflare account credentials are required for the D1 usage meter.');
}
const requireKnown = process.env.REQUIRE_KNOWN_D1_WRITE_BUDGET === 'true';
const allowPause = process.env.ALLOW_D1_WRITE_PAUSE_DEPLOY === 'true';
const tempDir = path.join(tmpdir(), `sayyer-d1-write-budget-${randomUUID()}`);
await mkdir(tempDir, { recursive: true, mode: 0o700 });
const run = args => {
  const result = spawnSync('npx', ['--yes', 'wrangler@4.173.1', ...args], {
    cwd: root, env: process.env, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error('Cloudflare D1 usage meter command failed; raw output was withheld.');
  return result.stdout;
};
const parse = text => { try { return JSON.parse(text); } catch { throw new Error('Cloudflare returned invalid D1 metadata JSON.'); } };
const quote = value => `'${String(value).replaceAll("'", "''")}'`;
const validId = id => typeof id === 'string' && /^[0-9a-f-]{32,36}$/iu.test(id);
const validName = name => typeof name === 'string' && /^[A-Za-z0-9_-]{1,64}$/u.test(name);

try {
  const databases = parse(run(['d1', 'list', '--json']));
  if (!Array.isArray(databases) || databases.length === 0) throw new Error('D1 inventory is empty or invalid.');
  const control = databases.filter(database => database?.name === 'sayyer-control-plane');
  if (control.length !== 1 || !validId(control[0].uuid ?? control[0].database_id)) {
    throw new Error('The control-plane D1 database was not uniquely resolved.');
  }
  const controlId = control[0].uuid ?? control[0].database_id;
  const generatedConfig = path.join(tempDir, 'wrangler.d1-write-budget.toml');
  const controlBinding = `name = "sayyer-d1-write-budget-meter"\ncompatibility_date = "2026-11-29"\n[[d1_databases]]\nbinding = "CONTROL_PLANE_DB"\ndatabase_name = "sayyer-control-plane"\ndatabase_id = "${controlId}"\n`;
  const configPath = path.join(tempDir, 'wrangler.info.toml');
  const measurements = [];
  let incomplete = false;
  for (const database of databases) {
    const id = database.uuid ?? database.database_id;
    if (!validName(database.name) || !validId(id)) { incomplete = true; continue; }
    await writeFile(configPath, `name = "sayyer-d1-write-budget-info"\ncompatibility_date = "2026-11-29"\n[[d1_databases]]\nbinding = "METER_DB"\ndatabase_name = "${database.name}"\ndatabase_id = "${id}"\n`, { mode: 0o600 });
    try {
      const info = parse(run(['d1', 'info', 'METER_DB', '--remote', '--config', configPath, '--json']));
      const rows = Number(info?.rows_written_24h);
      if (!Number.isSafeInteger(rows) || rows < 0) { incomplete = true; continue; }
      measurements.push(rows);
    } catch { incomplete = true; }
  }
  const rowsWritten24h = incomplete || measurements.length !== databases.length
    ? null : measurements.reduce((sum, rows) => sum + rows, 0);
  const status = rowsWritten24h === null ? 'unknown' : classifyD1WriteBudget(rowsWritten24h);
  const sampledAt = new Date().toISOString();
  const report = { status, rowsWritten24h, routeThreshold: D1_WRITE_ROUTE_THRESHOLD,
    pauseThreshold: D1_WRITE_PAUSE_THRESHOLD, dailyLimit: D1_WRITE_DAILY_LIMIT,
    measuredDatabases: measurements.length, inventoryDatabases: databases.length,
    sampledAt, staleAfterMinutes: 10,
    published: false,
    note: 'Unknown or incomplete telemetry is not written over an existing good control-plane sample. A fresh known sample is required before production deploy; afterward unknown telemetry does not pause existing D1 merchants, but new registrations remain PostgreSQL-only or fail closed.' };
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `## D1 daily write budget\n\n- Status: **${status}**\n- Measured account rows_written_24h: **${rowsWritten24h ?? 'unknown'}**\n- New-signup PostgreSQL routing threshold: **${D1_WRITE_ROUTE_THRESHOLD}**\n- Existing D1 tenant write-pause threshold: **${D1_WRITE_PAUSE_THRESHOLD}**\n- Planning limit: **${D1_WRITE_DAILY_LIMIT}**\n- D1 databases with complete measurements: **${measurements.length}/${databases.length}**\n- Sampled at: ${sampledAt}\n- Snapshot published: **pending**\n\nUnknown/incomplete readings do not overwrite the last good snapshot. Production release preflight requires a known reading; a confirmed pause threshold requires a separate approval.\n`);
  }
  if (status === 'unknown') {
    console.log(JSON.stringify(report));
    throw new Error('D1 usage telemetry is incomplete; the last good snapshot was left untouched.');
  }
  if (requireKnown && status === 'pause_d1' && !allowPause) {
    console.log(JSON.stringify(report));
    throw new Error('The measured D1 budget is at the pause threshold; require explicit approval before deploying a Worker that will pause existing D1 writes.');
  }

  await writeFile(generatedConfig, controlBinding, { mode: 0o600 });
  const sql = `INSERT INTO d1_write_budget
      (budget_id, status, rows_written_24h, route_threshold, pause_threshold, daily_limit, source_database_count, sampled_at, updated_at)
    VALUES ('account', ${quote(status)}, ${rowsWritten24h}, ${D1_WRITE_ROUTE_THRESHOLD}, ${D1_WRITE_PAUSE_THRESHOLD}, ${D1_WRITE_DAILY_LIMIT},
      ${measurements.length}, ${quote(sampledAt)}, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
    ON CONFLICT(budget_id) DO UPDATE SET status=excluded.status, rows_written_24h=excluded.rows_written_24h,
      route_threshold=excluded.route_threshold, pause_threshold=excluded.pause_threshold, daily_limit=excluded.daily_limit,
      source_database_count=excluded.source_database_count, sampled_at=excluded.sampled_at,
      updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')`;
  run(['d1', 'execute', 'CONTROL_PLANE_DB', '--remote', '--config', generatedConfig, '--command', sql]);
  report.published = true;
  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `\nSnapshot published: **yes**.\n`);
  }
  console.log(JSON.stringify(report));
} finally {
  await rm(tempDir, { recursive: true, force: true });
}
