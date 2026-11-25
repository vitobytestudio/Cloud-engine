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

/* ─── الجلسات — KV (نمط نكسوس) ─── */
export type Session = { userId: string; csrf: string };
export async function createSession(env: Env, userId: string): Promise<{ token: string; csrf: string }> {
  const token = hex(24), csrf = hex(16);
  await env.CACHE_KV.put("sess:" + token, JSON.stringify({ u: userId, csrf, exp: now() + 90 * 86400_000 }), { expirationTtl: 90 * 86400 });
  return { token, csrf };
}
export async function getSession(env: Env, req: Request): Promise<Session | null> {
  const tok = parseCookies(req)["vs_s"];
  if (!tok || !/^[0-9a-f]{48}$/.test(tok)) return null;
  const raw = await env.CACHE_KV.get("sess:" + tok);
  if (!raw) return null;
  try {
    const s = JSON.parse(raw) as { u: string; csrf: string; exp: number };
    if (!s.u || s.exp < now()) return null;
    return { userId: s.u, csrf: s.csrf };
  } catch { return null; }
}
export async function destroySession(env: Env, req: Request): Promise<void> {
  const tok = parseCookies(req)["vs_s"];
  /* قتل فوري موثوق: DELETE لا يبطل كاش حافة KV — شبه قبر بـ PUT يُرفض فوراً في getSession */
  if (tok && /^[0-9a-f]{48}$/.test(tok))
    await env.CACHE_KV.put("sess:" + tok, JSON.stringify({ revoked: true, exp: 0 }), { expirationTtl: 120 });
}

/* ─── حد المعدل (نمط نكسوس) ─── */
export async function rl(env: Env, key: string, limit: number, windowSec: number): Promise<boolean> {
  const k = `rl:${key}`;
  const cur = Number((await env.CACHE_KV.get(k)) ?? "0");
  if (cur >= limit) return false;
  await env.CACHE_KV.put(k, String(cur + 1), { expirationTtl: Math.max(60, windowSec) });
  return true;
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
