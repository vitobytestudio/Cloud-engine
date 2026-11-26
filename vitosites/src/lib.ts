/* ═══ VITOSITES — مكتبة المساعدة (أنماط نكسوس/ناكساب المجرّبة) ═══ */
import type { Env } from "./env";

export function hex(n: number): string {
  const u8 = new Uint8Array(n);
  crypto.getRandomValues(u8);
  return [...u8].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export const now = () => Date.now();
export const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s);

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...headers } });
}
export function bad(error: string, status = 400): Response {
  return json({ error }, status);
}

export async function sha256hex(s: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}

export function ctEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(token: string, https: boolean): string {
  return `vs_s=${token}; Path=/; HttpOnly; SameSite=Lax;${https ? " Secure;" : ""} Max-Age=${90 * 86400}`;
}
export const clearCookie = `vs_s=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;

/* ─── مخزن الحالة على D1 — بديل KV كلياً (كتابات أرخص مئة ضعف + حذف فوري متسق بلا حيل) ─── */
export async function kvGet(env: Env, k: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT v FROM kv_state WHERE k = ?1 AND exp > ?2").bind(k, now()).first<{ v: string }>();
  return r?.v ?? null;
}
export async function kvPut(env: Env, k: string, v: string, ttlSec: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO kv_state (k, v, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp")
      .bind(k, v, now() + Math.max(60, ttlSec) * 1000),
    env.DB.prepare("DELETE FROM kv_state WHERE exp <= ?1").bind(now()),
  ]);
}
export async function kvDel(env: Env, k: string): Promise<void> {
  await env.DB.prepare("DELETE FROM kv_state WHERE k = ?1").bind(k).run();
}
export async function kvPutBlob(env: Env, k: string, b: Uint8Array | ArrayBuffer, ttlSec: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO kv_blob (k, b, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET b = excluded.b, exp = excluded.exp")
      .bind(k, b, now() + Math.max(3600, ttlSec) * 1000),
    env.DB.prepare("DELETE FROM kv_blob WHERE exp <= ?1").bind(now()),
  ]);
}
export async function kvGetBlob(env: Env, k: string): Promise<ArrayBuffer | null> {
  const r = await env.DB.prepare("SELECT b FROM kv_blob WHERE k = ?1 AND exp > ?2").bind(k, now()).first<{ b: ArrayBuffer }>();
  return r?.b ?? null;
}

/* ─── الجلسات — D1 (نمط نكسوس) ─── */
export type Session = { userId: string; csrf: string };
export async function createSession(env: Env, userId: string): Promise<{ token: string; csrf: string }> {
  const token = hex(24), csrf = hex(16);
  await kvPut(env, "sess:" + token, JSON.stringify({ u: userId, csrf }), 90 * 86400);
  return { token, csrf };
}
export async function getSession(env: Env, req: Request): Promise<Session | null> {
  const tok = parseCookies(req)["vs_s"];
  if (!tok || !/^[0-9a-f]{48}$/.test(tok)) return null;
  const raw = await kvGet(env, "sess:" + tok);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { u: string; csrf: string };
    if (!s.u || !s.csrf) return null;
    return { userId: s.u, csrf: s.csrf };
  } catch { return null; }
}
export async function destroySession(env: Env, req: Request): Promise<void> {
  const tok = parseCookies(req)["vs_s"];
  /* D1 حذفه فوري ومتسق — الخروج يقتل الجلسة حقيقةً (لا شبه قبر ولا كاش حافة) */
  if (tok && /^[0-9a-f]{48}$/.test(tok)) await kvDel(env, "sess:" + tok);
}

/* ─── حد المعدل — UPSERT ذري واحد بلا سباق قراءة-ثم-كتابة ─── */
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

/* ─── تحقق المدخلات ─── */
export const isEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 190;
export const isK0 = (k: string) => /^[0-9a-f]{64}$/.test(k);
export const isHttpsUrl = (s: string) => /^https:\/\/[^\s]+$/.test(s) && s.length <= 500;
export function isStr(s: string, min: number, max: number): boolean { return typeof s === "string" && s.length >= min && s.length <= max; }
export const isCode = (c: string) => /^[0-9a-f]{8}$/.test(c);

/* ─── إعدادات المالك (الأسعار بيدك من اللوحة) ─── */
export async function getSetting(env: Env, k: string, dflt: string): Promise<string> {
  const r = await env.DB.prepare("SELECT v FROM settings WHERE k = ?1").bind(k).first<{ v: string }>();
  return r?.v ?? dflt;
}
export async function audit(env: Env, action: string, detail: string): Promise<void> {
  await env.DB.prepare("INSERT INTO audit (id, action, detail, created_at) VALUES (?1,?2,?3,?4)").bind("a" + hex(8), action, clip(detail, 300), now()).run();
}
