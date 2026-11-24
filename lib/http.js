// Utilidades compartidas por las funciones de /api.

/** IP del visitante. Solo se confía en x-forwarded-for en Vercel o con TRUST_PROXY=1. */
export function clientIp(req) {
  const trustProxy = process.env.VERCEL || process.env.TRUST_PROXY === "1";
  const forwarded = trustProxy ? String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() : "";
  return forwarded || (req.socket && req.socket.remoteAddress) || "desconocida";
}

// Límite simple en memoria (se reinicia con el proceso; es una protección básica).
const buckets = new Map();
export function limited(key, max, windowMs) {
  const now = Date.now();
  const arr = (buckets.get(key) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  buckets.set(key, arr);
  if (buckets.size > 10000) buckets.clear();
  return arr.length > max;
}

export function readBody(req) {
  let body = req.body;
  if (typeof body === "string") { try { body = JSON.parse(body); } catch { body = null; } }
  return body && typeof body === "object" ? body : null;
}

export const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
