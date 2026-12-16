import { execFileSync } from 'node:child_process';

if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
  console.error('::error::Cloudflare credentials are not configured for the read-only D1 inventory audit.');
  process.exit(1);
}

let databases;
try {
  const output = execFileSync('npx', ['--yes', 'wrangler@4.173.1', 'd1', 'list', '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  databases = JSON.parse(output);
} catch {
  console.error('::error::Read-only D1 inventory failed; provider output was withheld.');
  process.exit(1);
}

if (!Array.isArray(databases) || databases.some(database => typeof database?.name !== 'string')) {
  console.error('::error::D1 inventory response had an unexpected format; no resource names were emitted.');
  process.exit(1);
}

const drillResources = databases.filter(database =>
  /^sayyer-drill-(?:control|tenant)-[0-9a-f]+$/iu.test(database.name),
);
const controlResources = drillResources.filter(database => database.name.startsWith('sayyer-drill-control-')).length;
const tenantResources = drillResources.length - controlResources;
console.log(`::notice title=Read-only D1 inventory::database_count=${databases.length};restore_drill_control_count=${controlResources};restore_drill_tenant_count=${tenantResources}. No database names or IDs were emitted; no resources were changed.`);
