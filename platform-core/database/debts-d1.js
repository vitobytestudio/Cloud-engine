import { decryptField, encryptField } from '../field-crypto.js';

function hex(bytes) { return [...bytes].map(value => value.toString(16).padStart(2, '0')).join(''); }
async function payloadHash(payload) {
  return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(payload)))));
}
function fieldContext(tenantId, debtId, field) {
  return `tenant:${tenantId}:debt:${debtId}:${field}`;
}
async function decryptDebt(row, keyring, payments) {
  const context = field => fieldContext(row.tenant_id, row.debt_id, field);
  const [debtorName, debtorPhone, note] = await Promise.all([
    decryptField(row.debtor_name_ciphertext, { keyVersion: row.encryption_key_version, keyring, context: context('debtor_name') }),
    row.debtor_phone_ciphertext
      ? decryptField(row.debtor_phone_ciphertext, { keyVersion: row.encryption_key_version, keyring, context: context('debtor_phone') }) : null,
    row.note_ciphertext
      ? decryptField(row.note_ciphertext, { keyVersion: row.encryption_key_version, keyring, context: context('note') }) : null,
  ]);
  const paidMinor = Number(row.paid_minor || 0);
  const amountMinor = Number(row.amount_minor);
  return {
    debtId: row.debt_id, debtorName, debtorPhone, note, amountMinor, paidMinor,
    remainingMinor: amountMinor - paidMinor, currency: row.currency,
    dueAt: row.due_at, occurredAt: row.occurred_at,
    status: paidMinor >= amountMinor ? 'paid' : 'open',
    payments: payments.filter(payment => payment.debt_id === row.debt_id).map(payment => ({
      paymentId: payment.payment_id, amountMinor: Number(payment.amount_minor), receivedAt: payment.received_at,
    })),
  };
}

export async function listD1MerchantDebts(db, tenantId, keyring) {
  const [debtResult, paymentResult] = await Promise.all([
    db.prepare(`SELECT d.tenant_id, d.debt_id, d.debtor_name_ciphertext, d.debtor_phone_ciphertext,
        d.note_ciphertext, d.encryption_key_version, d.amount_minor, d.currency, d.due_at,
        d.occurred_at, COALESCE(SUM(p.amount_minor), 0) AS paid_minor
      FROM merchant_debts d LEFT JOIN merchant_debt_payments p
        ON p.tenant_id = d.tenant_id AND p.debt_id = d.debt_id
      WHERE d.tenant_id = ?1 AND NOT EXISTS (
        SELECT 1 FROM merchant_debt_voids v WHERE v.tenant_id = d.tenant_id AND v.debt_id = d.debt_id
      )
      GROUP BY d.tenant_id, d.debt_id
      ORDER BY CASE WHEN COALESCE(SUM(p.amount_minor), 0) >= d.amount_minor THEN 1 ELSE 0 END,
        CASE WHEN d.due_at IS NULL THEN 1 ELSE 0 END, d.due_at, d.occurred_at DESC
      LIMIT 500`).bind(tenantId).all(),
    db.prepare(`SELECT payment_id, debt_id, amount_minor, received_at FROM merchant_debt_payments
      WHERE tenant_id = ?1 ORDER BY received_at DESC, payment_id DESC LIMIT 2000`).bind(tenantId).all(),
  ]);
  const payments = paymentResult.results || [];
  const debts = await Promise.all((debtResult.results || []).map(row => decryptDebt(row, keyring, payments)));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const open = debts.filter(debt => debt.remainingMinor > 0);
  return {
    debts,
    summary: {
      openCount: open.length,
      overdueCount: open.filter(debt => debt.dueAt && debt.dueAt < today).length,
      outstandingMinor: open.reduce((sum, debt) => sum + debt.remainingMinor, 0),
    },
  };
}

export async function createD1MerchantDebt(db, tenantId, actorId, input, { activeVersion, keyring }) {
  const payload = { debtorName: input.debtorName, debtorPhone: input.debtorPhone || null,
    note: input.note || null, amountMinor: input.amountMinor, dueAt: input.dueAt || null };
  const requestHash = await payloadHash(payload);
  const prior = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debts
    WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
  if (prior) return prior.request_hash === requestHash
    ? { debtId: prior.debt_id, idempotent: true }
    : { error: 'idempotency_key_reused' };
  const debtId = crypto.randomUUID();
  const encrypted = await Promise.all([
    encryptField(payload.debtorName, { activeVersion, keyring, context: fieldContext(tenantId, debtId, 'debtor_name') }),
    payload.debtorPhone
      ? encryptField(payload.debtorPhone, { activeVersion, keyring, context: fieldContext(tenantId, debtId, 'debtor_phone') }) : null,
    payload.note
      ? encryptField(payload.note, { activeVersion, keyring, context: fieldContext(tenantId, debtId, 'note') }) : null,
  ]);
  const result = await db.prepare(`INSERT INTO merchant_debts
      (tenant_id, debt_id, request_id, request_hash, debtor_name_ciphertext, debtor_phone_ciphertext,
        note_ciphertext, encryption_key_version, amount_minor, due_at, occurred_at, created_by)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
    ON CONFLICT (tenant_id, request_id) DO NOTHING`)
    .bind(tenantId, debtId, input.requestId, requestHash, encrypted[0].ciphertext,
      encrypted[1]?.ciphertext || null, encrypted[2]?.ciphertext || null, activeVersion,
      input.amountMinor, payload.dueAt, input.occurredAt, actorId).run();
  const changed = result?.meta?.changes ?? result?.changes ?? 0;
  if (changed > 0) return { debtId, idempotent: false };
  const concurrent = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debts
    WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
  return concurrent?.request_hash === requestHash
    ? { debtId: concurrent.debt_id, idempotent: true }
    : { error: 'idempotency_key_reused' };
}

export async function voidD1MerchantDebt(db, tenantId, actorId, input) {
  const requestHash = await payloadHash({ debtId: input.debtId });
  const prior = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debt_voids
    WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
  if (prior) return prior.debt_id === input.debtId && prior.request_hash === requestHash
    ? { idempotent: true }
    : { error: 'idempotency_key_reused' };
  const debt = await db.prepare(`SELECT debt_id FROM merchant_debts
    WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
  if (!debt) return { error: 'debt_not_found' };
  const existingVoid = await db.prepare(`SELECT request_id FROM merchant_debt_voids
    WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
  if (existingVoid) return { idempotent: true };
  try {
    const result = await db.prepare(`INSERT INTO merchant_debt_voids
        (tenant_id, debt_id, request_id, request_hash, actor_id)
      VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (tenant_id, debt_id) DO NOTHING`)
      .bind(tenantId, input.debtId, input.requestId, requestHash, actorId).run();
    const changed = result?.meta?.changes ?? result?.changes ?? 0;
    if (changed > 0) return { idempotent: false };
    const concurrent = await db.prepare(`SELECT request_id, request_hash FROM merchant_debt_voids
      WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
    if (concurrent) return { idempotent: true };
    const reused = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debt_voids
      WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
    return reused?.debt_id === input.debtId && reused.request_hash === requestHash
      ? { idempotent: true }
      : { error: 'idempotency_key_reused' };
  } catch (error) {
    const existing = await db.prepare(`SELECT debt_id FROM merchant_debt_voids
      WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
    if (existing) return { idempotent: true };
    const reused = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debt_voids
      WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
    if (reused) return { error: 'idempotency_key_reused' };
    throw error;
  }
}

export async function recordD1MerchantDebtPayment(db, tenantId, actorId, input) {
  const payload = { debtId: input.debtId, amountMinor: input.amountMinor };
  const requestHash = await payloadHash(payload);
  const prior = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debt_payments
    WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
  if (prior) return prior.debt_id === input.debtId && prior.request_hash === requestHash
    ? { idempotent: true }
    : { error: 'idempotency_key_reused' };
  const voided = await db.prepare(`SELECT 1 AS voided FROM merchant_debt_voids
    WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
  if (voided) return { error: 'debt_voided' };
  const debt = await db.prepare(`SELECT d.amount_minor,
      COALESCE((SELECT SUM(p.amount_minor) FROM merchant_debt_payments p
        WHERE p.tenant_id = d.tenant_id AND p.debt_id = d.debt_id), 0) AS paid_minor
    FROM merchant_debts d WHERE d.tenant_id = ?1 AND d.debt_id = ?2`).bind(tenantId, input.debtId).first();
  if (!debt) return { error: 'debt_not_found' };
  if (Number(debt.amount_minor) - Number(debt.paid_minor) < input.amountMinor) return { error: 'payment_exceeds_balance' };
  const paymentId = crypto.randomUUID();
  const receivedAt = new Date().toISOString();
  try {
    const result = await db.prepare(`INSERT INTO merchant_debt_payments
        (tenant_id, payment_id, debt_id, request_id, request_hash, amount_minor, received_at, created_by)
      VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
      ON CONFLICT (tenant_id, request_id) DO NOTHING`)
      .bind(tenantId, paymentId, input.debtId, input.requestId, requestHash,
        input.amountMinor, receivedAt, actorId).run();
    const changed = result?.meta?.changes ?? result?.changes ?? 0;
    if (changed > 0) return { paymentId, idempotent: false };
    const concurrent = await db.prepare(`SELECT debt_id, request_hash FROM merchant_debt_payments
      WHERE tenant_id = ?1 AND request_id = ?2`).bind(tenantId, input.requestId).first();
    return concurrent?.debt_id === input.debtId && concurrent?.request_hash === requestHash
      ? { idempotent: true }
      : { error: 'idempotency_key_reused' };
  } catch (error) {
    const nowVoided = await db.prepare(`SELECT 1 AS voided FROM merchant_debt_voids
      WHERE tenant_id = ?1 AND debt_id = ?2`).bind(tenantId, input.debtId).first();
    if (nowVoided) return { error: 'debt_voided' };
    const current = await db.prepare(`SELECT d.amount_minor,
        COALESCE((SELECT SUM(p.amount_minor) FROM merchant_debt_payments p
          WHERE p.tenant_id = d.tenant_id AND p.debt_id = d.debt_id), 0) AS paid_minor
      FROM merchant_debts d WHERE d.tenant_id = ?1 AND d.debt_id = ?2`).bind(tenantId, input.debtId).first();
    if (current && Number(current.amount_minor) - Number(current.paid_minor) < input.amountMinor) return { error: 'payment_exceeds_balance' };
    throw error;
  }
}
