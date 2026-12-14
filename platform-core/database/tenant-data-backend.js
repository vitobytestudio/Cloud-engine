import { postgresTenantBackendEnabled, tenantPostgresConnectionString, withHyperdriveClient } from './postgres/hyperdrive-client.js';
import { deleteTenantState, ensureTenantState } from './postgres/tenant-repository.js';

export function tenantDataBackendConfigured(env) {
  const mode = env?.TENANT_DATA_BACKEND || 'd1';
  if (!['d1', 'postgres'].includes(mode)) return false;
  return postgresTenantBackendEnabled(env)
    ? Boolean(tenantPostgresConnectionString(env))
    : Boolean(env?.TENANT_DATA_DB);
}

export async function initializeTenantData(env, tenantId) {
  if (postgresTenantBackendEnabled(env)) {
    return withHyperdriveClient(env, client => ensureTenantState(client, tenantId));
  }
  if (!env?.TENANT_DATA_DB) throw new Error('tenant_data_unavailable');
  return env.TENANT_DATA_DB.prepare('INSERT INTO tenant_state (tenant_id) VALUES (?1)')
    .bind(tenantId).run();
}

export async function removeTenantDataRegistry(env, tenantId) {
  if (postgresTenantBackendEnabled(env)) {
    return withHyperdriveClient(env, client => deleteTenantState(client, tenantId));
  }
  if (!env?.TENANT_DATA_DB) throw new Error('tenant_data_unavailable');
  return env.TENANT_DATA_DB.prepare('DELETE FROM tenant_state WHERE tenant_id = ?1')
    .bind(tenantId).run();
}
