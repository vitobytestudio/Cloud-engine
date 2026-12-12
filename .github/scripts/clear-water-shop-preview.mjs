const targetName = 'water-shop-template-preview-0c157bc6';
const expectedTables = ['audit_events', 'auth_attempts', 'auth_credentials', 'shop_records', 'store_meta', 'store_profiles'];
const token = process.env.CLOUDFLARE_API_TOKEN;
const account = process.env.CLOUDFLARE_ACCOUNT_ID;
if (process.env.CONFIRM_DATABASE !== targetName) throw new Error('Exact database confirmation did not match; nothing changed.');
if (!token || !account) throw new Error('Cloudflare API credentials are not configured; nothing changed.');

const root = `https://api.cloudflare.com/client/v4/accounts/${account}`;
async function api(path, options = {}) {
  const response = await fetch(root + path, { ...options, headers: {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  } });
  const payload = await response.json().catch(() => null);
  if (!response.ok || payload?.success !== true) throw new Error(`Cloudflare request failed (${response.status}).`);
  return payload.result;
}

const databases = [];
for (let page = 1; page <= 20; page += 1) {
  const result = await api(`/d1/database?page=${page}&per_page=100`);
  if (!Array.isArray(result)) throw new Error('Unexpected D1 inventory; nothing changed.');
  databases.push(...result);
  if (result.length < 100) break;
}
const matches = databases.filter(database => database.name === targetName);
if (matches.length !== 1) throw new Error(`Expected exactly one D1 named ${targetName}; found ${matches.length}. Nothing changed.`);
const database = matches[0];
const query = async sql => {
  const result = await api(`/d1/database/${database.uuid}/query`, {
    method: 'POST', body: JSON.stringify({ sql, params: [] }),
  });
  if (!Array.isArray(result) || !result[0]) throw new Error('Unexpected D1 query response.');
  return result[0].results || [];
};

// Fail closed unless the selected database still has exactly the reviewed app schema.
const schemaRows = await query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
const appTables = schemaRows.map(row => String(row.name)).filter(name => name !== '_cf_KV').sort();
if (JSON.stringify(appTables) !== JSON.stringify([...expectedTables].sort())) {
  throw new Error(`Preview schema did not match the reviewed table set; nothing changed. Found: ${appTables.join(', ')}`);
}
const before = {};
for (const table of expectedTables) {
  const rows = await query(`SELECT COUNT(*) AS row_count FROM "${table}"`);
  before[table] = Number(rows[0]?.row_count);
  if (!Number.isSafeInteger(before[table]) || before[table] < 0) throw new Error(`Could not count ${table}; nothing changed.`);
}
const removedRows = Object.values(before).reduce((sum, count) => sum + count, 0);
const fmt = value => Number(value).toLocaleString('en-US');
const beforeLines = expectedTables.map(table => `- ${table}: ${fmt(before[table])} rows`).join('\n');
await writeFileSummary(`# Preview D1 data clear\n\n- Exact target: **${targetName}**\n- Verified application tables: ${expectedTables.join(', ')}\n- Rows before clear:\n${beforeLines}\n- Cloudflare internal _cf_KV was excluded.\n`);
console.log(`::notice title=Preview D1 pre-clear count::${fmt(removedRows)} application rows across six reviewed tables; internal _cf_KV excluded.`);

// These six application tables have no foreign-key dependencies; preserve all schema and indexes.
for (const table of expectedTables) await query(`DELETE FROM "${table}"`);
const after = {};
for (const table of expectedTables) {
  const rows = await query(`SELECT COUNT(*) AS row_count FROM "${table}"`);
  after[table] = Number(rows[0]?.row_count);
  if (after[table] !== 0) throw new Error(`Post-clear verification failed for ${table}.`);
}
const finalLines = expectedTables.map(table => `- ${table}: ${fmt(after[table])} rows`).join('\n');
await writeFileSummary(`# Preview D1 data clear — verified\n\n- Exact target: **${targetName}**\n- Rows removed: **${fmt(removedRows)}**\n- Remaining rows:\n${finalLines}\n- D1 database and table schema preserved.\n- Internal _cf_KV table and all other databases were not touched.\n`);
console.log(`::notice title=Preview D1 clear verified::${fmt(removedRows)} rows removed; all six application tables are empty and schema remains intact.`);

async function writeFileSummary(content) {
  const fs = await import('node:fs/promises');
  await fs.writeFile(process.env.GITHUB_STEP_SUMMARY, content);
}
