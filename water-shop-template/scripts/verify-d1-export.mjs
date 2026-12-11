#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export function verifySqliteBackup(sqlite, sql) {
  sqlite.exec(sql);
  const integrity = sqlite.prepare('PRAGMA integrity_check').get();
  if (integrity?.integrity_check !== 'ok') throw new Error('SQLite integrity_check did not return ok');
  const required = ['store_meta', 'store_profiles', 'shop_records', 'auth_credentials', 'auth_attempts'];
  const tables = new Set(sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(row => row.name));
  for (const name of required) if (!tables.has(name)) throw new Error(`Backup is missing required table: ${name}`);
  const mismatches = sqlite.prepare(`
    SELECT
      (SELECT COUNT(*) FROM shop_records r LEFT JOIN store_meta m ON m.shop_id = r.shop_id WHERE m.shop_id IS NULL) AS orphan_records,
      (SELECT COUNT(*) FROM store_profiles p LEFT JOIN store_meta m ON m.shop_id = p.shop_id WHERE m.shop_id IS NULL) AS orphan_profiles,
      (SELECT COUNT(*) FROM store_meta m WHERE m.product_count != (SELECT COUNT(*) FROM shop_records r WHERE r.shop_id = m.shop_id AND r.record_type = 'product')) AS product_count_mismatches,
      (SELECT COUNT(*) FROM store_meta m WHERE m.sale_count != (SELECT COUNT(*) FROM shop_records r WHERE r.shop_id = m.shop_id AND r.record_type = 'sale')) AS sale_count_mismatches,
      (SELECT COUNT(*) FROM store_meta m WHERE m.purchase_count != (SELECT COUNT(*) FROM shop_records r WHERE r.shop_id = m.shop_id AND r.record_type = 'purchase')) AS purchase_count_mismatches
  `).get();
  if (Object.values(mismatches).some(value => Number(value) !== 0)) throw new Error('Backup tenant references or stored record counters do not match');
  const summary = sqlite.prepare(`
    SELECT COUNT(*) AS tenants,
      (SELECT COUNT(*) FROM shop_records WHERE record_type='product') AS products,
      (SELECT COUNT(*) FROM shop_records WHERE record_type='sale') AS sales,
      (SELECT COUNT(*) FROM shop_records WHERE record_type='purchase') AS purchases
    FROM store_meta
  `).get();
  return Object.fromEntries(Object.entries(summary).map(([key, value]) => [key, Number(value)]));
}

async function main() {
  const input = process.argv[2];
  if (!input || input.startsWith('-')) throw new Error('Usage: node scripts/verify-d1-export.mjs <wrangler-export.sql>');
  const sql = await readFile(resolve(input), 'utf8');
  const dir = await mkdtemp(join(tmpdir(), 'shop-d1-restore-check-'));
  const sqlite = new DatabaseSync(join(dir, 'restore-test.sqlite'));
  try {
    const summary = verifySqliteBackup(sqlite, sql);
    console.log(`Restore test passed: ${summary.tenants} tenant(s), ${summary.products} product(s), ${summary.sales} sale(s), ${summary.purchases} purchase(s).`);
    console.log('The SQL dump was loaded only into a temporary local SQLite database; no IDs or business values were printed.');
  } finally {
    sqlite.close();
    await rm(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(`Backup restore verification failed: ${error.message}`); process.exitCode = 1; });
}
