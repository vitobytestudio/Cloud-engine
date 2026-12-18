import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NONPROD_PROJECT_REF = 'ufozzxbzzkhbktrxuiok';
const migrationVersion = 'postgres-tenant-data-0004-invoice-batches';
const targetArgument = process.argv.find(arg => arg.startsWith('--target='));
const target = targetArgument?.slice('--target='.length);
if (!['nonprod', 'production'].includes(target)) throw new Error('Specify --target=nonprod or --target=production.');
if (target === 'production' && process.env.CONFIRM_PRODUCTION_POSTGRES_MIGRATION !== 'true') {
  throw new Error('Production PostgreSQL migration requires the explicit release approval input.');
}
const connectionString = target === 'production'
  ? process.env.SAYYER_PRODUCTION_ADMIN_DATABASE_URL
  : process.env.SAYYER_NONPROD_DATABASE_URL;
const projectRef = target === 'production'
  ? process.env.SUPABASE_PRODUCTION_PROJECT_REF
  : process.env.SUPABASE_NONPROD_PROJECT_REF;
if (!connectionString || !projectRef || !/^[a-z0-9]{20}$/u.test(projectRef)) {
  throw new Error(`The ${target} PostgreSQL migration connection or expected project reference is missing.`);
}
if (target === 'production' && projectRef === NONPROD_PROJECT_REF) {
  throw new Error('Production migration refuses the configured non-production Supabase project.');
}
if (target === 'nonprod' && projectRef !== NONPROD_PROJECT_REF) {
  throw new Error('The non-production migration target must match the approved isolated Supabase project.');
}
let parsed;
try { parsed = new URL(connectionString); } catch { throw new Error('The PostgreSQL migration connection URL is invalid.'); }
if (!['postgres:', 'postgresql:'].includes(parsed.protocol) || !parsed.hostname || !parsed.username || !parsed.password) {
  throw new Error('The PostgreSQL migration URL must contain a PostgreSQL host and login.');
}
const poolerHost = 'aws-0-eu-west-1.pooler.supabase.com';
const directHost = `db.${projectRef}.supabase.co`;
const login = decodeURIComponent(parsed.username);
const poolerProjectMatches = parsed.hostname === poolerHost && login.endsWith(`.${projectRef}`);
if (parsed.hostname !== directHost && !poolerProjectMatches) {
  throw new Error(`Refusing to migrate a ${target} database whose host does not match its approved Supabase project.`);
}
if (decodeURIComponent(parsed.pathname.slice(1)) !== 'postgres') {
  throw new Error('The PostgreSQL migration URL must target the postgres database.');
}
const migration = await readFile(path.join(root, 'database/postgres/migrations/0004_invoice_batch_storage.sql'), 'utf8');
const connectionCandidates = [{ url: new URL(connectionString), path: parsed.hostname.endsWith('.pooler.supabase.com') ? 'supabase_pooler' : 'direct_database' }];
if (target === 'nonprod' && parsed.hostname === directHost && login.split('.')[0] === 'postgres') {
  const pooler = new URL(connectionString);
  pooler.hostname = poolerHost;
  pooler.port = '5432';
  pooler.username = `postgres.${projectRef}`;
  connectionCandidates.push({ url: pooler, path: 'supabase_session_pooler' });
}
let sql;
let connectionPath;
const connectionErrors = [];
for (const candidate of connectionCandidates) {
  const client = postgres(candidate.url.href, {
    max: 1, connect_timeout: 10, idle_timeout: 5, ssl: 'require', prepare: false, fetch_types: false,
  });
  try {
    await client`SELECT 1`;
    sql = client;
    connectionPath = candidate.path;
    break;
  } catch (error) {
    connectionErrors.push({ path: candidate.path, error });
    await client.end({ timeout: 2 }).catch(() => {});
  }
}
if (!sql) {
  const summaries = connectionErrors.map(({ path: candidatePath, error }) => {
    const code = /^[0-9A-Z]{5}$/u.test(String(error?.code || '')) ? ` [SQLSTATE ${error.code}]` : '';
    return `${candidatePath}: ${error?.name || 'Error'}${code}: ${String(error?.message || error).replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/giu, '[database URL redacted]').replace(/[\r\n\t]+/gu, ' ').slice(0, 500)}`;
  });
  throw new AggregateError(connectionErrors.map(item => item.error), `All approved ${target} PostgreSQL connection paths failed: ${summaries.join(' | ')}`);
}

async function assertRuntimeRole(client) {
  const roles = await client`
    SELECT rolname, rolcanlogin, rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolbypassrls
    FROM pg_roles WHERE rolname IN ('sayyer_app', 'sayyer_runtime') ORDER BY rolname`;
  const app = roles.find(role => role.rolname === 'sayyer_app');
  const runtime = roles.find(role => role.rolname === 'sayyer_runtime');
  if (!app || app.rolcanlogin || app.rolsuper || app.rolcreatedb || app.rolcreaterole || app.rolbypassrls) {
    throw new Error('The restricted NOLOGIN sayyer_app role is missing or has unsafe attributes.');
  }
  if (!runtime || !runtime.rolcanlogin || runtime.rolsuper || runtime.rolcreatedb || runtime.rolcreaterole
    || !runtime.rolinherit || runtime.rolbypassrls) {
    throw new Error('The restricted LOGIN sayyer_runtime role is missing or has unsafe attributes.');
  }
  const membership = await client`SELECT 1 FROM pg_auth_members m
    JOIN pg_roles member ON member.oid = m.member
    JOIN pg_roles parent ON parent.oid = m.roleid
    WHERE member.rolname = 'sayyer_runtime' AND parent.rolname = 'sayyer_app'`;
  if (!membership.length) throw new Error('sayyer_runtime must inherit the sayyer_app runtime grant role.');
}

async function assertMigrationAndPrivileges(client) {
  const ledger = await client`SELECT 1 FROM tenant_data_migrations WHERE version = ${migrationVersion}`;
  if (!ledger.length) throw new Error('PostgreSQL migration 0004 did not record its version.');
  const tables = await client`SELECT
      to_regclass('public.tenant_invoice_batches') IS NOT NULL AS batches,
      to_regclass('public.tenant_invoice_voids') IS NOT NULL AS voids,
      to_regclass('public.tenant_invoice_batches_p00') IS NOT NULL AS batch_partition,
      to_regclass('public.tenant_invoice_voids_p00') IS NOT NULL AS void_partition`;
  const schema = tables[0];
  if (!schema?.batches || !schema?.voids || !schema?.batch_partition || !schema?.void_partition) {
    throw new Error('PostgreSQL invoice batch/return tables or hash partitions are missing.');
  }
  const grants = await client`SELECT
      has_table_privilege('sayyer_runtime', 'tenant_invoice_batches', 'SELECT') AS batch_select,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_batches', 'INSERT') AS batch_insert,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_batches_p00', 'SELECT') AS partition_select,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_batches_p00', 'INSERT') AS partition_insert,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_voids', 'SELECT') AS void_select,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_voids', 'INSERT') AS void_insert,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_batches_p00', 'UPDATE') AS batch_update,
      has_table_privilege('sayyer_runtime', 'tenant_invoice_voids_p00', 'UPDATE') AS void_update`;
  const privilege = grants[0];
  if (!privilege || !privilege.batch_select || !privilege.batch_insert || !privilege.partition_select
    || !privilege.partition_insert || !privilege.void_select || !privilege.void_insert
    || privilege.batch_update || privilege.void_update) {
    throw new Error('sayyer_runtime batch/return grants do not match the least-privilege policy.');
  }
  const rls = await client`SELECT relname, relrowsecurity, relforcerowsecurity FROM pg_class
    WHERE oid IN ('public.tenant_invoice_batches'::regclass, 'public.tenant_invoice_voids'::regclass,
      'public.tenant_invoice_batches_p00'::regclass, 'public.tenant_invoice_voids_p00'::regclass)`;
  if (rls.length !== 4 || rls.some(row => !row.relrowsecurity || !row.relforcerowsecurity)) {
    throw new Error('Forced row-level security is not enabled on every batch/return relation.');
  }
}

try {
  await sql.begin(async tx => {
    await tx`SELECT pg_advisory_xact_lock(7368617979657204)`;
    const base = await tx`SELECT 1 FROM tenant_data_migrations WHERE version = 'postgres-tenant-data-0001'`;
    if (!base.length) throw new Error('PostgreSQL base tenant schema 0001 is not installed.');
    await assertRuntimeRole(tx);
    const applied = await tx`SELECT 1 FROM tenant_data_migrations WHERE version = ${migrationVersion}`;
    if (!applied.length) await tx.unsafe(migration);
    await assertMigrationAndPrivileges(tx);
  });
  console.log(JSON.stringify({ target, migrationVersion, result: 'verified',
    runtimeRole: 'sayyer_runtime inherits least-privilege sayyer_app',
    tablePrivileges: 'SELECT,INSERT only on batch and return tables/partitions',
    rls: 'forced on both partitioned parents and partitions' }));
} catch (error) {
  const chain = [];
  for (let current = error, depth = 0; current && depth < 5; current = current.cause, depth += 1) {
    const code = /^[0-9A-Z]{5}$/u.test(String(current.code || '')) ? ` [SQLSTATE ${current.code}]` : '';
    const message = String(current.message || current).replace(/\bpostgres(?:ql)?:\/\/[^\s"'<>]+/giu, '[database URL redacted]')
      .replace(/[\r\n\t]+/gu, ' ').slice(0, 1200);
    chain.push(`${current.name || 'Error'}${code}: ${message}`);
  }
  const diagnostic = chain.join(' <- ');
  console.error(`Non-production PostgreSQL migration verification failed: ${diagnostic}`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const { appendFile } = await import('node:fs/promises');
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `\n## PostgreSQL migration 0004 diagnostic\n\n\`${diagnostic.replaceAll('`', "'")}\`\n`);
  }
  console.log(`::error title=PostgreSQL migration 0004::${diagnostic.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`);
  throw error;
} finally {
  await sql.end({ timeout: 5 }).catch(() => {});
}
