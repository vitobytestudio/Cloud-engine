/* ═══ الخزينة — مكتبة المساعدة (أنماط الدار: D1 حصراً، بلا KV) ═══ */
import type { Env } from "./env";

export const DAY_S = 86400;
export const now = () => Date.now();

export function hex(n: number): string {
  const u8 = new Uint8Array(n);
  crypto.getRandomValues(u8);
  return [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function clip(s: string, n: number): string {
  return typeof s === "string" ? (s.length > n ? s.slice(0, n) : s) : "";
}

export function str(b: unknown, k: string): string {
  if (!b || typeof b !== "object") return "";
  const v = (b as Record<string, unknown>)[k];
  return typeof v === "string" ? v : "";
}

export async function sha256hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function ctEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/* ─── مخزن الحالة على D1 (نمط الدار) ─── */
export async function kvPut(env: Env, k: string, v: string, ttlSec: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO kv_state (k, v, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp")
      .bind(k, v, now() + Math.max(60, ttlSec) * 1000),
    env.DB.prepare("DELETE FROM kv_state WHERE exp <= ?1").bind(now()),
  ]);
}
export async function kvGet(env: Env, k: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT v FROM kv_state WHERE k = ?1 AND exp > ?2").bind(k, now()).first<{ v: string }>();
  return r?.v ?? null;
}
export async function kvDel(env: Env, k: string): Promise<void> {
  await env.DB.prepare("DELETE FROM kv_state WHERE k = ?1").bind(k).run();
}
export async function setting(env: Env, k: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT v FROM settings WHERE k = ?1").bind(k).first<{ v: string }>();
  return r?.v ?? null;
}
export async function setSetting(env: Env, k: string, v: string): Promise<void> {
  await env.DB.prepare("INSERT INTO settings (k, v) VALUES (?1, ?2) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(k, v).run();
}

/* ─── حد المعدل — UPSERT ذري (نمط الدار) ─── */
export async function rl(env: Env, key: string, limit: number, windowSec: number): Promise<boolean> {
  const r = await env.DB.prepare(
    "INSERT INTO kv_state (k, v, exp) VALUES (?1, '1', ?2) " +
    "ON CONFLICT(k) DO UPDATE SET " +
    "v = CASE WHEN kv_state.exp <= ?3 THEN '1' ELSE CAST(CAST(kv_state.v AS INTEGER) + 1 AS TEXT) END, " +
    "exp = CASE WHEN kv_state.exp <= ?3 THEN ?2 ELSE kv_state.exp END " +
    "RETURNING v"
  ).bind("rl:" + key, now() + Math.max(60, windowSec) * 1000, now()).first<{ v: string }>();
  return Number(r?.v ?? 1) <= limit;
}

/* ─── الجلسات — D1 (قتل فوري بالحذف الحقيقي) ─── */
export const SESS_TTL = 12 * 3600;
export async function createSession(env: Env): Promise<{ tok: string; csrf: string }> {
  const tok = hex(24), csrf = hex(16);
  await kvPut(env, "sess:" + tok, JSON.stringify({ csrf }), SESS_TTL);
  return { tok, csrf };
}
export async function getSession(env: Env, req: Request): Promise<{ csrf: string } | null> {
  const tok = parseCookies(req)["kz_s"];
  if (!tok || !/^[0-9a-f]{48}$/.test(tok)) return null;
  const raw = await kvGet(env, "sess:" + tok);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { csrf: string };
    return s.csrf ? { csrf: s.csrf } : null;
  } catch { return null; }
}
export async function destroySession(env: Env, req: Request): Promise<void> {
  const tok = parseCookies(req)["kz_s"];
  if (tok && /^[0-9a-f]{48}$/.test(tok)) await kvDel(env, "sess:" + tok);
}
export function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.get("cookie") || "";
  const out: Record<string, string> = {};
  for (const part of raw.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
export function sessionCookie(tok: string, https: boolean): string {
  return `kz_s=${tok}; Path=/; HttpOnly; SameSite=Strict;${https ? " Secure;" : ""} Max-Age=${SESS_TTL}`;
}
export const clearCookie = "kz_s=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0";

/* ─── أسعار الصرف الرسمية — مصادر بلا مفاتيح، كاش 24 ساعة، وأمانة كاملة عن الحالة ─── */
export async function rates(env: Env): Promise<{ rates: Record<string, number>; fetched_at: number; stale: boolean } | null> {
  const fresh = await kvGet(env, "fx:fresh");
  if (fresh) { try { return JSON.parse(fresh); } catch {} }
  for (const url of [
    "https://api.frankfurter.dev/v1/latest?base=EUR",
    "https://open.er-api.com/v6/latest/EUR",
  ]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
      if (!r.ok) continue;
      const j = (await r.json()) as { rates?: Record<string, number> };
      const DZD = j.rates?.DZD, USD = j.rates?.USD;
      if (typeof DZD === "number" && typeof USD === "number" && DZD > 10 && USD > 0.9) {
        const out = { rates: { EUR: 1, DZD, USD }, fetched_at: now(), stale: false };
        await kvPut(env, "fx:fresh", JSON.stringify(out), DAY_S);
        await setSetting(env, "fx:last", JSON.stringify(out));
        return out;
      }
    } catch { /* المصدر التالي */ }
  }
  const last = await setting(env, "fx:last");
  if (last) { try { const j = JSON.parse(last); j.stale = true; return j; } catch {} }
  return null;
}
