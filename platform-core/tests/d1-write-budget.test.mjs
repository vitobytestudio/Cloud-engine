import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyD1WriteBudget, d1TenantWritesAllowed, readD1WriteBudget } from '../database/d1-write-budget.js';

const sampledAt = '2026-12-16T12:00:00.000Z';
const row = (status, rows, sampled = sampledAt) => ({ status, rows_written_24h: rows,
  route_threshold: 60000, pause_threshold: 75000, daily_limit: 100000, source_database_count: 7, sampled_at: sampled });
const dbFor = result => ({ prepare: () => ({ first: async () => result }) });

test('D1 account budget thresholds remain classified as advisory route and pause signals', () => {
  assert.equal(classifyD1WriteBudget(59_999), 'normal');
  assert.equal(classifyD1WriteBudget(60_000), 'route_postgres');
  assert.equal(classifyD1WriteBudget(74_999), 'route_postgres');
  assert.equal(classifyD1WriteBudget(75_000), 'pause_d1');
  assert.equal(classifyD1WriteBudget(100_000), 'pause_d1');
  assert.equal(classifyD1WriteBudget(null), 'unknown');
});

test('D1 writes remain available at advisory thresholds or with stale telemetry', async () => {
  assert.equal((await readD1WriteBudget(dbFor(null), Date.parse(sampledAt))).status, 'unknown');
  assert.equal((await readD1WriteBudget(dbFor(row('normal', 10, 'invalid')), Date.parse(sampledAt))).status, 'unknown');
  assert.equal((await readD1WriteBudget(dbFor(row('normal', 10, '2026-12-16T11:49:00.000Z')), Date.parse(sampledAt))).status, 'unknown');
  const atPauseSignal = await d1TenantWritesAllowed(dbFor(row('pause_d1', 75_000)), Date.parse(sampledAt));
  assert.equal(atPauseSignal.allowed, true);
  assert.equal(atPauseSignal.warning, true);
  const atRouteSignal = await d1TenantWritesAllowed(dbFor(row('route_postgres', 60_000)), Date.parse(sampledAt));
  assert.equal(atRouteSignal.allowed, true);
  assert.equal(atRouteSignal.warning, false);
  for (const telemetry of [null, row('normal', 10, 'invalid'), row('normal', 10, '2026-12-16T11:49:00.000Z')]) {
    const decision = await d1TenantWritesAllowed(dbFor(telemetry), Date.parse(sampledAt));
    assert.equal(decision.status, 'unknown');
    assert.equal(decision.allowed, true);
    assert.equal(decision.warning, true);
  }
});
