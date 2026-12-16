import { execFileSync } from 'node:child_process';

if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
  console.error('::error::Cloudflare credentials are not configured for isolated D1 drill cleanup.');
  process.exit(1);
}

function listDatabases() {
  try {
    const output = execFileSync('npx', ['--yes', 'wrangler@4.173.1', 'd1', 'list', '--json'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: process.env,
    });
    const databases = JSON.parse(output);
    if (!Array.isArray(databases) || databases.some(database => typeof database?.name !== 'string')) {
      throw new Error('Unexpected inventory response');
    }
    return databases;
  } catch {
    console.error('::error::Could not safely enumerate D1 databases; no resources were deleted.');
    process.exit(1);
  }
}

const drillPattern = /^sayyer-drill-(?:control|tenant)-[0-9a-f]{32}$/iu;
const candidates = listDatabases().filter(database => drillPattern.test(database.name));
let deleted = 0;
for (const database of candidates) {
  try {
    execFileSync('npx', [
      '--yes', 'wrangler@4.173.1', 'd1', 'delete', database.name, '--skip-confirmation',
    ], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    deleted += 1;
  } catch {
    console.error(`::error::Could not delete one exact-pattern isolated restore-drill database; no names or IDs were emitted.`);
    process.exitCode = 1;
  }
}

const remaining = listDatabases().filter(database => drillPattern.test(database.name)).length;
console.log(`::notice title=Isolated D1 drill cleanup::matched=${candidates.length};deleted=${deleted};remaining=${remaining}. Only uniquely named synthetic restore-drill databases were targeted; merchant and production shard databases were not targeted.`);
if (remaining !== 0) process.exitCode = 1;
