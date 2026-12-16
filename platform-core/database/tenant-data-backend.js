import { tenantPostgresConnectionString, withHyperdriveClient } from './postgres/hyperdrive-client.js';
import { deleteTenantState, ensureTenantState } from './postgres/tenant-repository.js';

const D1_BINDING_PATTERN = /^TENANT_DATA_DB(?:_[A-Z0-9]{1,8})?$/u;

export function tenantDataBackendConfigured(env, backend = 'd1', bindingName = 'TENANT_DATA_DB') {
  if (backend === 'postgres') return Boolean(tenantPostgresConnectionString(env));
  if (backend === 'd1') {
    const name = bindingName || 'TENANT_DATA_DB';
    return D1_BINDING_PATTERN.test(name) && Boolean(env?.[name]);
  }
  return false;
}

async function readTenantShard(env, tenantId) {
  if (!env?.CONTROL_PLANE_DB || typeof tenantId !== 'string' || !tenantId) {
    throw new Error('tenant_data_unavailable');
  }
  const assignment = await env.CONTROL_PLANE_DB.prepare(`
    SELECT shard.shard_key, shard.backend, shard.binding_name
    FROM store_shard_assignments AS assignment
    JOIN data_shards AS shard ON shard.shard_key = assignment.shard_key
    WHERE assignment.store_id = ?1 AND assignment.retired_at IS NULL
      AND shard.state IN ('ready', 'draining')
  `).bind(tenantId).first();
  const bindingName = assignment?.binding_name || 'TENANT_DATA_DB';
  if (!assignment || !tenantDataBackendConfigured(env, assignment.backend, bindingName)) {
    throw new Error('tenant_data_unavailable');
  }
  return { ...assignment, binding_name: bindingName };
}

export async function tenantDataBackendForStore(env, tenantId) {
  return (await readTenantShard(env, tenantId)).backend;
}

export async function tenantD1DatabaseForStore(env, tenantId) {
  const shard = await readTenantShard(env, tenantId);
  if (shard.backend !== 'd1') throw new Error('tenant_data_unavailable');
  return env[shard.binding_name];
}

function stableShardIndex(value, count) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  }
  return (hash >>> 0) % count;
}

export async function selectTenantD1Shard(env, tenantId) {
  if (!env?.CONTROL_PLANE_DB || typeof tenantId !== 'string' || !tenantId) return null;
  const result = await env.CONTROL_PLANE_DB.prepare(`
    SELECT shard_key, binding_name
    FROM data_shards
    WHERE state = 'ready' AND backend = 'd1'
    ORDER BY shard_key
  `).all();
  const byBinding = new Map();
  for (const shard of result?.results || []) {
    const bindingName = shard.binding_name || 'TENANT_DATA_DB';
    if (!tenantDataBackendConfigured(env, 'd1', bindingName)) continue;
    const prior = byBinding.get(bindingName);
    if (!prior || shard.shard_key < prior.shard_key) byBinding.set(bindingName, { ...shard, binding_name: bindingName });
  }
  const candidates = [...byBinding.values()].sort((a, b) => a.shard_key.localeCompare(b.shard_key));
  if (candidates.length === 0) return null;
  return candidates[stableShardIndex(tenantId, candidates.length)];
}

export async function initializeTenantData(env, tenantId, backend = 'd1', bindingName = 'TENANT_DATA_DB') {
  if (backend === 'postgres') {
    return withHyperdriveClient(env, client => ensureTenantState(client, tenantId));
  }
  if (!tenantDataBackendConfigured(env, backend, bindingName)) throw new Error('tenant_data_unavailable');
  return env[bindingName || 'TENANT_DATA_DB'].prepare('INSERT INTO tenant_state (tenant_id) VALUES (?1)')
    .bind(tenantId).run();
}

export async function removeTenantDataRegistry(env, tenantId, backend = 'd1', bindingName = 'TENANT_DATA_DB') {
  if (backend === 'postgres') {
    return withHyperdriveClient(env, client => deleteTenantState(client, tenantId));
  }
  if (!tenantDataBackendConfigured(env, backend, bindingName)) throw new Error('tenant_data_unavailable');
  return env[bindingName || 'TENANT_DATA_DB'].prepare('DELETE FROM tenant_state WHERE tenant_id = ?1')
    .bind(tenantId).run();
}
