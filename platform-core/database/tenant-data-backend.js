import { tenantPostgresConnectionString, withHyperdriveClient } from './postgres/hyperdrive-client.js';
import { deleteTenantState, ensureTenantState } from './postgres/tenant-repository.js';

export function tenantDataBackendConfigured(env, backend = 'd1') {
  if (backend === 'postgres') return Boolean(tenantPostgresConnectionString(env));
  if (backend === 'd1') return Boolean(env?.TENANT_DATA_DB);
  return false;
}

export async function tenantDataBackendForStore(env, tenantId) {
  if (!env?.CONTROL_PLANE_DB || typeof tenantId !== 'string' || !tenantId) {
    throw new Error('tenant_data_unavailable');
  }
  const assignment = await env.CONTROL_PLANE_DB.prepare(`
    SELECT shard.backend
    FROM store_shard_assignments AS assignment
    JOIN data_shards AS shard ON shard.shard_key = assignment.shard_key
    WHERE assignment.store_id = ?1 AND assignment.retired_at IS NULL
      AND shard.state IN ('ready', 'draining')
  `).bind(tenantId).first();
  const backend = assignment?.backend;
  if (!tenantDataBackendConfigured(env, backend)) throw new Error('tenant_data_unavailable');
  return backend;
}

export async function initializeTenantData(env, tenantId, backend = 'd1') {
  if (backend === 'postgres') {
    return withHyperdriveClient(env, client => ensureTenantState(client, tenantId));
  }
  if (backend !== 'd1' || !env?.TENANT_DATA_DB) throw new Error('tenant_data_unavailable');
  return env.TENANT_DATA_DB.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?1)')
    .bind(tenantId).run();
}

export async function removeTenantDataRegistry(env, tenantId, backend = 'd1') {
  if (backend === 'postgres') {
    return withHyperdriveClient(env, client => deleteTenantState(client, tenantId));
  }
  if (backend !== 'd1' || !env?.TENANT_DATA_DB) throw new Error('tenant_data_unavailable');
  return env.TENANT_DATA_DB.prepare('DELETE FROM tenant_state WHERE tenant_id = ?1')
    .bind(tenantId).run();
}
