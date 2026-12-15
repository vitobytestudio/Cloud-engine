const projectRef = 'ufozzxbzzkhbktrxuiok';
const token = process.env.SUPABASE_ACCESS_TOKEN
  || process.env.SUPABASE_MANAGEMENT_TOKEN
  || process.env.SUPABASE_MANAGEMENT_API_TOKEN
  || process.env.SUPABASE_PROJECT_ACCESS_TOKEN
  || process.env.SUPABASE_API_TOKEN
  || process.env.SUPABASE_TOKEN
  || process.env.SUPABASE_PAT
  || process.env.SUPABASE_PERSONAL_ACCESS_TOKEN
  || process.env.SUPABASE_ADMIN_TOKEN;

if (!token) {
  let discovery = 'unavailable';
  const githubToken = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;
  if (githubToken && repository) {
    try {
      const response = await fetch(`https://api.github.com/repos/${repository}/actions/secrets?per_page=100`, {
        headers: {
          Authorization: `Bearer ${githubToken}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
        },
      });
      if (response.ok) {
        const payload = await response.json();
        const names = (Array.isArray(payload.secrets) ? payload.secrets : [])
          .map(secret => secret.name)
          .filter(name => typeof name === 'string' && /supabase/i.test(name));
        discovery = names.length ? names.join(', ') : 'no Supabase-named repository secrets found';
      } else {
        discovery = `secret-name listing unavailable (HTTP ${response.status})`;
      }
    } catch {
      discovery = 'secret-name listing unavailable';
    }
  }
  console.error(`Supabase management token is unavailable under supported names; metadata-only lookup: ${discovery}. Secret values were not read or logged.`);
  process.exit(2);
}

const api = 'https://api.supabase.com/v1';
const endpoints = {
  project: `/projects/${projectRef}`,
  networkConfig: `/projects/${projectRef}/config/network-restrictions`,
  networkDirect: `/projects/${projectRef}/network-restrictions`,
  backups: `/projects/${projectRef}/database/backups`,
};

async function readEndpoint(path) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${api}${path}`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      signal: controller.signal,
    });
    const data = response.ok ? await response.json().catch(() => null) : null;
    return { status: response.status, data };
  } catch {
    return { status: 'unreachable', data: null };
  } finally {
    clearTimeout(timeout);
  }
}

const project = await readEndpoint(endpoints.project);
const projectData = project.data && typeof project.data === 'object' ? project.data : {};
const organizationId = typeof projectData.organization_id === 'string' ? projectData.organization_id : null;
const [networkConfig, networkDirect, backups, organization] = await Promise.all([
  readEndpoint(endpoints.networkConfig),
  readEndpoint(endpoints.networkDirect),
  readEndpoint(endpoints.backups),
  organizationId ? readEndpoint(`/organizations/${encodeURIComponent(organizationId)}`) : Promise.resolve({ status: 'unknown', data: null }),
]);
const network = networkConfig.status >= 200 && networkConfig.status < 300 ? networkConfig : networkDirect;
const networkData = network.data && typeof network.data === 'object' ? network.data : {};
const organizationData = organization.data && typeof organization.data === 'object' ? organization.data : {};
const backupData = backups.data;
const projectStatus = [projectData.status, projectData.status_new, projectData.infra_status]
  .find(value => typeof value === 'string') || null;
const plan = [projectData.plan, projectData.compute_plan, projectData.organization_plan, projectData.tier,
  organizationData.plan, organizationData.organization_plan, organizationData.tier]
  .find(value => typeof value === 'string') || null;
const backupEntries = flattenObjects(backupData);
const backupFieldPaths = backupEntries.map(([path]) => path).slice(0, 40);
const backupList = Array.isArray(backupData)
  ? backupData
  : backupEntries
    .filter(([path]) => /(^|\.)(backups|available_backups|daily_backups|physical_backups)$/iu.test(path))
    .map(([, value]) => value)
    .find(Array.isArray) || null;
const pitrEnabled = backupEntries
  .filter(([path]) => /(^|\.)(pitr_enabled|point_in_time_recovery_enabled)$/iu.test(path))
  .map(([, value]) => value)
  .find(value => typeof value === 'boolean') ?? null;
function flattenObjects(value, path = '', depth = 0) {
  if (!value || typeof value !== 'object' || depth > 4) return [];
  const entries = [];
  for (const [key, child] of Object.entries(value)) {
    if (!/^[A-Za-z0-9_-]{1,64}$/u.test(key)) continue;
    const childPath = path ? `${path}.${key}` : key;
    entries.push([childPath, child]);
    entries.push(...flattenObjects(child, childPath, depth + 1));
  }
  return entries;
}
const networkEntries = flattenObjects(networkData);
const networkFieldPaths = networkEntries.map(([path]) => path).slice(0, 40);
const addressLists = networkEntries
  .filter(([path]) => /(^|\.)(allowed_cidrs|db_allowed_cidrs|dbAllowedCidrs|dbAllowedCidrsV6|allowed_addresses|allowed_ips|cidrs|rules)$/iu.test(path))
  .map(([, value]) => value)
  .filter(Array.isArray);
const allowedAddresses = addressLists.flat();
const networkOpenToAll = allowedAddresses.some(value => typeof value === 'string'
  && ['0.0.0.0/0', '::/0', '*'].includes(value.trim()));
const networkEnabled = networkEntries
  .filter(([path]) => /(^|\.)(enabled|restrictions_enabled|network_restrictions_enabled)$/iu.test(path))
  .map(([, value]) => value)
  .find(value => typeof value === 'boolean')
  ?? (addressLists.length > 0 ? allowedAddresses.length > 0 && !networkOpenToAll : null);
const backupWalgEnabled = backupEntries
  .filter(([path]) => /(^|\.)walg_enabled$/iu.test(path))
  .map(([, value]) => value)
  .find(value => typeof value === 'boolean') ?? null;

const safeString = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,48}$/u.test(value) ? value : null;
const report = {
  project_api_status: Number.isInteger(project.status) ? project.status : 'unreachable',
  project_status: safeString(projectStatus),
  plan_visible: Boolean(plan),
  plan_label: safeString(plan),
  organization_api_status: Number.isInteger(organization.status) ? organization.status : 'unreachable',
  network_config_api_status: Number.isInteger(networkConfig.status) ? networkConfig.status : 'unreachable',
  network_direct_api_status: Number.isInteger(networkDirect.status) ? networkDirect.status : 'unreachable',
  network_restrictions_enabled: networkEnabled,
  network_open_to_all: networkOpenToAll,
  network_allow_rule_count: allowedAddresses.length,
  network_field_paths: networkFieldPaths,
  backups_api_status: Number.isInteger(backups.status) ? backups.status : 'unreachable',
  backup_record_count: backupList?.length ?? null,
  backup_field_paths: backupFieldPaths,
  point_in_time_recovery_enabled: pitrEnabled,
  backup_archiver_enabled: backupWalgEnabled,
  restore_drill: 'not exposed by read-only management API audit',
};
const reportJson = JSON.stringify(report);
console.log(reportJson);
console.log(`::notice title=Sanitized Supabase readiness gates::${reportJson}`);
if (process.env.GITHUB_STEP_SUMMARY) {
  const { appendFile } = await import('node:fs/promises');
  await appendFile(process.env.GITHUB_STEP_SUMMARY, `## Supabase readiness audit\n\n\`\`\`json\n${JSON.stringify(report, null, 2)}\n\`\`\`\n`);
}

const projectHealthy = project.status >= 200 && project.status < 300
  && ['ACTIVE_HEALTHY', 'ACTIVE'].includes(projectStatus);
const backupEvidence = backups.status >= 200 && backups.status < 300
  && ((backupList && backupList.length > 0) || pitrEnabled === true);
const networkEvidence = network.status >= 200 && network.status < 300 && networkEnabled === true;
if (!projectHealthy || !plan || !backupEvidence || !networkEvidence) process.exitCode = 1;
