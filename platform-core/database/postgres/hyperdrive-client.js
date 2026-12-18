import { recordRegistrationTrace } from '../registration-trace.js';

const poolsByConnectionString = new Map();

function safeErrorLabel(error) {
  const chain = [];
  for (let current = error, depth = 0; current && depth < 4; current = current.cause, depth += 1) {
    const sqlState = /^[0-9A-Z]{5}$/u.test(String(current.code || '')) ? String(current.code) : '';
    const message = String(current.message || '').toLowerCase();
    const category = /too many connections|remaining connection slots/u.test(message) ? 'connection_limit'
      : /connection.*closed|closed.*connection/u.test(message) ? 'connection_closed'
        : /timeout|timed out/u.test(message) ? 'timeout'
          : /tls|ssl|certificate/u.test(message) ? 'tls'
            : /authentication|password|role/u.test(message) ? 'authentication'
              : /transaction.*aborted|aborted.*transaction/u.test(message) ? 'transaction_aborted'
                : /connect|socket|network/u.test(message) ? 'connectivity'
                  : /^[a-z]+error$/iu.test(String(current.name || '')) ? String(current.name).replace(/Error$/u, '').toLowerCase() || 'error'
                    : 'unknown';
    const detail = message.replace(/postgres(?:ql)?:\/\/[^\s]+/giu, '[db-url]')
      .replace(/'[^']*'/gu, '[value]').replace(/\b[a-f0-9-]{16,}\b/giu, '[id]')
      .replace(/[^a-z0-9 ]/gu, ' ').trim().replace(/\s+/gu, '_').slice(0, 40);
    chain.push(sqlState || `${category}${detail ? `_${detail}` : ''}`);
  }
  return chain.join('_').replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 48) || 'unknown';
}

export function postgresTenantBackendEnabled(env) {
  return env?.TENANT_DATA_BACKEND === 'postgres';
}

export function tenantPostgresConnectionString(env) {
  // Cloudflare injects this value through a Hyperdrive binding. The string
  // fallback is intentionally accepted only as an object property for tests
  // and local adapters, never as a plain Wrangler variable.
  const connectionString = env?.TENANT_POSTGRES?.connectionString;
  return typeof connectionString === 'string' && /^postgres(?:ql)?:\/\/[^\s]+$/u.test(connectionString)
    ? connectionString : null;
}

async function poolFor(connectionString, env, startedAt) {
  let poolPromise = poolsByConnectionString.get(connectionString);
  if (!poolPromise) {
    poolPromise = (async () => {
      await recordRegistrationTrace(env, 'hyperdrive-before-postgres-import', startedAt);
      const { default: postgres } = await import('postgres');
      await recordRegistrationTrace(env, 'hyperdrive-after-postgres-import', startedAt);
      return postgres(connectionString, {
        // Hyperdrive owns upstream pooling. Keep each Worker isolate's client small.
        max: 5,
        idle_timeout: 20,
        connect_timeout: 10,
        prepare: false,
        fetch_types: false,
      });
    })();
    poolsByConnectionString.set(connectionString, poolPromise);
  }
  try {
    return await poolPromise;
  } catch (error) {
    poolsByConnectionString.delete(connectionString);
    throw error;
  }
}

export function queryClientForReservedConnection(connection, { transactionManaged = false, trace = null } = {}) {
  if (!connection || typeof connection.unsafe !== 'function') {
    throw new TypeError('A PostgreSQL connection is required.');
  }
  let rollbackRequested = false;
  return {
    async query(text, values = []) {
      if (typeof text !== 'string' || !Array.isArray(values)) {
        throw new TypeError('PostgreSQL query and values have an invalid shape.');
      }
      if (transactionManaged && /^(?:BEGIN|COMMIT|ROLLBACK)\s*;?$/iu.test(text.trim())) {
        if (/^ROLLBACK/iu.test(text.trim())) rollbackRequested = true;
        return { rows: [], rowCount: 0 };
      }
      try {
        const rows = await connection.unsafe(text, values);
        return { rows, rowCount: Number(rows.count ?? rows.length) };
      } catch (error) {
        const kind = String(text.match(/^\s*([A-Za-z]+)/u)?.[1] || 'other').toLowerCase();
        const reason = safeErrorLabel(error);
        if (typeof trace === 'function') await trace(`query-${kind}-failed-${reason}`);
        throw error;
      }
    },
    get rollbackRequested() { return rollbackRequested; },
  };
}

/**
 * Run work inside one transaction-bound Hyperdrive connection. postgres.js
 * pool.begin pins tenant RLS and multi-query writes to the same session.
 */
export async function withHyperdriveClient(env, callback) {
  const startedAt = Date.now();
  const trace = stage => recordRegistrationTrace(env, `hyperdrive-${stage}`, startedAt);
  const connectionString = tenantPostgresConnectionString(env);
  if (typeof connectionString !== 'string' || !/^postgres(?:ql)?:\/\//u.test(connectionString)) {
    throw new Error('tenant_postgres_unavailable');
  }
  if (typeof callback !== 'function') throw new TypeError('A PostgreSQL callback is required.');

  await trace('before-pool');
  const pool = await poolFor(connectionString, env, startedAt);
  await trace('after-pool');
  await trace('before-begin');
  const rollbackSignal = Symbol('managed-transaction-rollback');
  let rollbackValue;
  try {
    return await pool.begin(async transaction => {
      await trace('after-begin');
      try {
        await trace('before-query-callback');
        const client = queryClientForReservedConnection(transaction, { transactionManaged: true, trace });
        const result = await callback(client);
        await trace('after-query-callback');
        if (client.rollbackRequested) {
          rollbackValue = result;
          throw rollbackSignal;
        }
        return result;
      } catch (error) {
        await trace(`callback-failed-${safeErrorLabel(error)}`);
        throw error;
      }
    });
  } catch (error) {
    if (error === rollbackSignal) return rollbackValue;
    await trace(`transaction-failed-${safeErrorLabel(error)}`);
    throw error;
  }
}
