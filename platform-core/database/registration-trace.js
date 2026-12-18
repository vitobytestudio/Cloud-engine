export async function recordRegistrationTrace(env, stage, startedAt = Date.now(), detail = null) {
  if (env?.HYPERDRIVE_INTEGRATION_SMOKE !== 'true' || !env.CONTROL_PLANE_DB) return;
  const safeStage = String(stage).replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 96);
  const safeDetail = detail && typeof detail === 'object' && !Array.isArray(detail)
    ? JSON.stringify(detail).slice(0, 2400) : null;
  try {
    await env.CONTROL_PLANE_DB.prepare(
      'INSERT INTO integration_registration_trace (stage, elapsed_ms, detail_json) VALUES (?1, ?2, ?3)',
    ).bind(safeStage, Math.max(0, Date.now() - startedAt), safeDetail).run();
  } catch { /* diagnostics must never change the registration decision */ }
}
