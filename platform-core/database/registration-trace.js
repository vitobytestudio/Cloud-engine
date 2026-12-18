export async function recordRegistrationTrace(env, stage, startedAt = Date.now()) {
  if (env?.HYPERDRIVE_INTEGRATION_SMOKE !== 'true' || !env.CONTROL_PLANE_DB) return;
  const safeStage = String(stage).replace(/[^a-zA-Z0-9_-]/gu, '').slice(0, 80);
  try {
    await env.CONTROL_PLANE_DB.prepare(
      'INSERT INTO integration_registration_trace (stage, elapsed_ms) VALUES (?1, ?2)',
    ).bind(safeStage, Math.max(0, Date.now() - startedAt)).run();
  } catch { /* diagnostics must never change the registration decision */ }
}
