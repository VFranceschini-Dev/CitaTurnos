// Utilidades compartidas por las funciones de /api.

/**
 * IP del visitante.
 * - En Vercel se usa x-real-ip (Vercel lo pone y no se puede falsificar).
 * - Con TRUST_PROXY=N (cantidad de proxies propios delante, normalmente 1) se toma la entrada
 *   N-ésima desde el final de x-forwarded-for: las primeras las puede inventar el visitante,
 *   la última la agrega nuestro proxy.
 * - Sin proxy, la IP de la conexión.
 */
export function clientIp(req) {
  const h = req.headers || {};
  if (process.env.VERCEL) {
    const real = String(h["x-real-ip"] || "").trim() || String(h["x-forwarded-for"] || "").split(",")[0].trim();
    if (real) return real;
  }
  const hops = Number(process.env.TRUST_PROXY) || 0;
  if (hops > 0) {
    const list = String(h["x-forwarded-for"] || "").split(",").map((s) => s.trim()).filter(Boolean);
    const ip = list[list.length - hops];
    if (ip) return ip;
  }
  return (req.socket && req.socket.remoteAddress) || "desconocida";
}

// Límite simple en memoria (se reinicia con el proceso; es una protección básica).
// Cada tipo de límite ("chat", "book", "panel-login"...) tiene su propia tabla, así que
// llenar una (por ejemplo con muchas IPs en el chat) no borra los contadores de las otras.
const tables = new Map();
const MAX_KEYS = 20000;
function prune(table, now) {
  for (const [k, b] of table) if (!b.t.length || now - b.t[b.t.length - 1] >= b.w) table.delete(k);
  // Si aun así hay demasiadas, se descartan las usadas hace más tiempo (nunca se borra todo de golpe).
  for (const k of table.keys()) { if (table.size <= MAX_KEYS) break; table.delete(k); }
}
function limitedMemory(key, max, windowMs) {
  const now = Date.now();
  const kind = String(key).split(":")[0];
  let table = tables.get(kind);
  if (!table) tables.set(kind, (table = new Map()));
  const b = table.get(key) || { w: windowMs, t: [] };
  b.w = Math.max(b.w, windowMs);
  b.t = b.t.filter((t) => now - t < windowMs);
  b.t.push(now);
  table.delete(key); table.set(key, b); // queda al final: las claves usadas hace poco se descartan último
  if (table.size > MAX_KEYS) prune(table, now);
  return b.t.length > max;
}

// Límite compartido entre instancias (necesario en Vercel, donde cada instancia tiene su propia memoria).
// Se activa con Upstash Redis (UPSTASH_REDIS_REST_URL/TOKEN) o Vercel KV (KV_REST_API_URL/TOKEN).
// Ventana fija: el primer pedido crea el contador con vencimiento y los siguientes lo suman.
const redisUrl = () => (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").replace(/\/+$/, "");
const redisToken = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
export const sharedLimitsEnabled = () => Boolean(redisUrl() && redisToken());
let warned = 0;

async function limitedRedis(key, max, windowMs) {
  const k = "citabot:rl:" + key;
  const r = await fetch(redisUrl() + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + redisToken(), "Content-Type": "application/json" },
    body: JSON.stringify([["SET", k, "0", "PX", String(windowMs), "NX"], ["INCR", k]]),
    signal: AbortSignal.timeout(3000),
  });
  const d = await r.json().catch(() => null);
  const n = Array.isArray(d) && d[1] && Number(d[1].result);
  if (!r.ok || !Number.isFinite(n)) throw new Error("Redis " + r.status);
  return n > max;
}

/** ¿Se pasó del límite? Usa Redis si está configurado; si falla o no está, la memoria del proceso. */
export async function limited(key, max, windowMs) {
  if (sharedLimitsEnabled()) {
    try { return await limitedRedis(key, max, windowMs); }
    catch (e) { if (Date.now() - warned > 60000) { warned = Date.now(); console.error("Límites: no se pudo usar Redis, uso la memoria:", e.message); } }
  }
  return limitedMemory(key, max, windowMs);
}

export function readBody(req) {
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = null; } }
  return body && typeof body === "object" ? body : null;
}

export const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
