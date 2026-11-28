/* ═══ VITO HANDS — مكتبة المساعدة (أنماط الدار المجربة: D1 حصراً بلا KV) ═══ */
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
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
}

/* ─── حد المعدل — UPSERT ذري واحد (نمط الدار) ─── */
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

/* ─── ذاكرة الوكلاء — D1 دائمة مع تنظيف بالكتابة (نمط الدار) ─── */
export async function memPut(env: Env, space: string, key: string, value: string, ttlSec: number): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO kv_state (k, v, exp) VALUES (?1, ?2, ?3) ON CONFLICT(k) DO UPDATE SET v = excluded.v, exp = excluded.exp")
      .bind("mem:" + space + ":" + key, value, now() + Math.max(3600, ttlSec) * 1000),
    env.DB.prepare("DELETE FROM kv_state WHERE exp <= ?1").bind(now()),
  ]);
}
export async function memGet(env: Env, space: string, key: string): Promise<string | null> {
  const r = await env.DB.prepare("SELECT v FROM kv_state WHERE k = ?1 AND exp > ?2").bind("mem:" + space + ":" + key, now()).first<{ v: string }>();
  return r?.v ?? null;
}
export async function memKeys(env: Env, space: string, prefix: string, limit: number): Promise<{ key: string; size: number }[]> {
  const rows = await env.DB.prepare(
    "SELECT substr(k, ?3) AS key, length(v) AS size FROM kv_state WHERE k LIKE ?1 AND exp > ?2 ORDER BY k LIMIT ?4"
  ).bind("mem:" + space + ":" + prefix + "%", now(), ("mem:" + space + ":").length + 1, limit).all<{ key: string; size: number }>();
  return rows.results ?? [];
}

/* ─── تنظيف HTML إلى نص نظيف (يد الـweb_fetch) ─── */
const ENT: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " ", middot: "·", hellip: "…", mdash: "—", ndash: "–", raquo: "»", laquo: "«", copy: "©", reg: "®" };
export function decodeEntities(s: string): string {
  return s.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return n > 0 && n < 65536 ? String.fromCodePoint(n) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
export function htmlToText(html: string, max = 9000): { title: string; text: string } {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = m ? clip(decodeEntities(m[1]).replace(/\s+/g, " ").trim(), 140) : "";
  let t = html.replace(/<(script|style|noscript|svg|head)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|h[1-6]|tr|section|article)>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n");
  t = decodeEntities(t).trim();
  if (t.length > max) t = t.slice(0, max) + "\n… [مقطوع]";
  return { title, text: t };
}
