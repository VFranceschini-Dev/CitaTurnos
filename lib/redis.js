// Cliente mínimo de Redis por HTTP (Upstash o Vercel KV), sin dependencias.
const url = () => (process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "").replace(/\/+$/, "");
const token = () => process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";
export const redisEnabled = () => Boolean(url() && token());

/** Ejecuta varios comandos en orden y devuelve sus resultados: redis([["GET","k"],["SET","k","v"]]). */
export async function redis(commands, timeoutMs = 5000) {
  const r = await fetch(url() + "/pipeline", {
    method: "POST",
    headers: { Authorization: "Bearer " + token(), "Content-Type": "application/json" },
    body: JSON.stringify(commands),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !Array.isArray(d)) throw new Error("Redis " + r.status + (d && d.error ? ": " + d.error : ""));
  return d.map((x) => {
    if (x && x.error) throw new Error("Redis: " + x.error);
    return x ? x.result : null;
  });
}
