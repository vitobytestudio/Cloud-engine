export const D1_WRITE_ROUTE_THRESHOLD = 60_000;
export const D1_WRITE_PAUSE_THRESHOLD = 75_000;
export const D1_WRITE_DAILY_LIMIT = 100_000;
export const D1_WRITE_BUDGET_MAX_AGE_MS = 10 * 60 * 1000;

export function classifyD1WriteBudget(rowsWritten24h, thresholds = {}) {
  const route = Number(thresholds.routeThreshold ?? D1_WRITE_ROUTE_THRESHOLD);
  const pause = Number(thresholds.pauseThreshold ?? D1_WRITE_PAUSE_THRESHOLD);
  const dailyLimit = Number(thresholds.dailyLimit ?? D1_WRITE_DAILY_LIMIT);
  if (!Number.isSafeInteger(rowsWritten24h) || rowsWritten24h < 0
    || !Number.isSafeInteger(route) || !Number.isSafeInteger(pause) || !Number.isSafeInteger(dailyLimit)
    || route <= 0 || pause <= route || dailyLimit <= pause) return 'unknown';
  if (rowsWritten24h >= pause) return 'pause_d1';
  if (rowsWritten24h >= route) return 'route_postgres';
  return 'normal';
}

export async function readD1WriteBudget(controlPlaneDb, now = Date.now()) {
  if (!controlPlaneDb?.prepare) return { status: 'unknown', reason: 'budget_store_unavailable' };
  try {
    const row = await controlPlaneDb.prepare(`SELECT status, rows_written_24h, route_threshold,
        pause_threshold, daily_limit, source_database_count, sampled_at
      FROM d1_write_budget WHERE budget_id = 'account'`).first();
    if (!row || !row.sampled_at || !Number.isFinite(Date.parse(row.sampled_at))) {
      return { status: 'unknown', reason: 'budget_sample_missing' };
    }
    const ageMs = now - Date.parse(row.sampled_at);
    if (ageMs < -60_000 || ageMs > D1_WRITE_BUDGET_MAX_AGE_MS) {
      return { status: 'unknown', reason: 'budget_sample_stale', sampledAt: row.sampled_at };
    }
    const rowsWritten24h = Number(row.rows_written_24h);
    const thresholds = { routeThreshold: Number(row.route_threshold), pauseThreshold: Number(row.pause_threshold),
      dailyLimit: Number(row.daily_limit) };
    const status = classifyD1WriteBudget(rowsWritten24h, thresholds);
    if (status === 'unknown' || row.status !== status) return { status: 'unknown', reason: 'budget_sample_invalid' };
    return { status, rowsWritten24h, sourceDatabaseCount: Number(row.source_database_count) || 0,
      sampledAt: row.sampled_at, ageMs, ...thresholds };
  } catch {
    return { status: 'unknown', reason: 'budget_store_unavailable' };
  }
}

export async function d1TenantWritesAllowed(controlPlaneDb, now = Date.now()) {
  const budget = await readD1WriteBudget(controlPlaneDb, now);
  // Unknown telemetry must not unexpectedly stop existing D1 merchants. Only a
  // fresh, valid measurement at the explicit pause threshold gates their writes.
  // Registration routing remains conservative and sends new tenants to PostgreSQL
  // (or fails closed when PostgreSQL is not ready).
  return { ...budget, allowed: budget.status !== 'pause_d1' };
}
