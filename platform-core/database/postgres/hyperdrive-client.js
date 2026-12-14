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

async function poolFor(connectionString) {
  let poolPromise = poolsByConnectionString.get(connectionString);
  if (!poolPromise) {
    poolPromise = import('postgres').then(({ default: postgres }) => postgres(connectionString, {
      // Hyperdrive owns upstream pooling. Keep each Worker isolate's client small.
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      prepare: false,
      fetch_types: false,
    }));
    poolsByConnectionString.set(connectionString, poolPromise);
  }
  try {
    return await poolPromise;
  } catch (error) {
    poolsByConnectionString.delete(connectionString);
    throw error;
  }
}

export function queryClientForReservedConnection(connection) {
  if (!connection || typeof connection.unsafe !== 'function') {
    throw new TypeError('A reserved PostgreSQL connection is required.');
  }
  return {
    async query(text, values = []) {
      if (typeof text !== 'string' || !Array.isArray(values)) {
        throw new TypeError('PostgreSQL query and values have an invalid shape.');
      }
      const rows = await connection.unsafe(text, values);
      return { rows, rowCount: Number(rows.count ?? rows.length) };
    },
  };
}

/**
 * Run work on one Hyperdrive-reserved connection. This is required for the
 * BEGIN/SET LOCAL/COMMIT sequence used by tenant RLS transactions.
 */
export async function withHyperdriveClient(env, callback) {
  const connectionString = tenantPostgresConnectionString(env);
  if (typeof connectionString !== 'string' || !/^postgres(?:ql)?:\/\//u.test(connectionString)) {
    throw new Error('tenant_postgres_unavailable');
  }
  if (typeof callback !== 'function') throw new TypeError('A PostgreSQL callback is required.');

  const connection = await (await poolFor(connectionString)).reserve();
  try {
    return await callback(queryClientForReservedConnection(connection));
  } finally {
    connection.release();
  }
}
