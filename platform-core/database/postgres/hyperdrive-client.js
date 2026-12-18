import { recordRegistrationTrace } from '../registration-trace.js';

const poolsByConnectionString = new Map();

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

export function queryClientForReservedConnection(connection, { transactionManaged = false } = {}) {
  if (!connection || typeof connection.unsafe !== 'function') {
    throw new TypeError('A PostgreSQL connection is required.');
  }
  return {
    async query(text, values = []) {
      if (typeof text !== 'string' || !Array.isArray(values)) {
        throw new TypeError('PostgreSQL query and values have an invalid shape.');
      }
      if (transactionManaged && /^(?:BEGIN|COMMIT|ROLLBACK)\s*;?$/iu.test(text.trim())) {
        return { rows: [], rowCount: 0 };
      }
      const rows = await connection.unsafe(text, values);
      return { rows, rowCount: Number(rows.count ?? rows.length) };
    },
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
  try {
    return await pool.begin(async transaction => {
      await trace('after-begin');
      try {
        await trace('before-query-callback');
        const result = await callback(queryClientForReservedConnection(transaction, { transactionManaged: true }));
        await trace('after-query-callback');
        return result;
      } catch (error) {
        await trace(`callback-failed-${String(error?.code || error?.name || 'unknown').replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 24)}`);
        throw error;
      }
    });
  } catch (error) {
    await trace(`transaction-failed-${String(error?.code || error?.name || 'unknown').replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 24)}`);
    throw error;
  }
}
