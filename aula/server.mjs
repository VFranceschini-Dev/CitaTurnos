// AulaPlan · VLF Soluciones IT. Servidor: node server.mjs
// Sirve la app (carpeta web/) y la API (/api/...). Datos en data/aulaplan.json (o AULA_DATA).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { join, dirname, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { crearStore } from "./lib/store.js";
import { crearApi, HttpError } from "./lib/api.js";
import { leerCookie, cookieSesion, usuarioDeToken } from "./lib/auth.js";

const root = dirname(fileURLToPath(import.meta.url));
if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".ico": "image/x-icon", ".json": "application/json" };
const MAX_BODY = 200000;

/** Arma el manejador HTTP. Se exporta para poder probarlo sin abrir un puerto real. */
export function crearApp({ archivo = process.env.AULA_DATA || join(root, "data", "aulaplan.json"), hoy } = {}) {
  const store = crearStore(archivo);
  const resolver = crearApi(store, hoy ? { hoy } : {});
  const intentos = new Map(); // límite simple de logins por IP
  const segura = process.env.COOKIE_SECURE === "1";

  function limitado(ip) {
    const ahora = Date.now();
    const t = (intentos.get(ip) || []).filter((x) => ahora - x < 15 * 60000);
    t.push(ahora);
    intentos.set(ip, t);
    if (intentos.size > 10000) intentos.delete(intentos.keys().next().value);
    return t.length > 20;
  }

  return async function handler(req, res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("X-Frame-Options", "DENY");
    const url = new URL(req.url, "http://localhost");
    const send = (status, obj, extra = {}) => {
      res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...extra });
      res.end(JSON.stringify(obj));
    };

    if (url.pathname === "/healthz") { res.setHeader("Content-Type", "text/plain"); return res.end("ok"); }

    if (url.pathname.startsWith("/api/")) {
      const r = resolver(req.method, url.pathname);
      if (!r) return send(404, { error: "No encontrado" });
      if (r === "metodo") return send(405, { error: "Método no permitido" });

      const cambia = req.method !== "GET" && req.method !== "HEAD";
      if (cambia) {
        // Protección CSRF: los cambios solo se aceptan desde la misma página (Origin igual al Host) y en JSON.
        const origin = req.headers.origin;
        if (origin && new URL(origin).host !== req.headers.host) return send(403, { error: "Origen no permitido" });
        if (!String(req.headers["content-type"] || "").includes("application/json")) return send(415, { error: "Se espera JSON" });
      }

      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > MAX_BODY) return send(413, { error: "El pedido es demasiado grande" }); chunks.push(c); }
      let body = {};
      if (chunks.length) { try { body = JSON.parse(Buffer.concat(chunks).toString("utf8")) || {}; } catch { return send(400, { error: "JSON inválido" }); } }
      if (typeof body !== "object" || Array.isArray(body)) body = {};

      const token = leerCookie(req);
      const usuario = usuarioDeToken(store.get(), token);
      if (!r.publica && !usuario) return send(401, { error: "Iniciá sesión" });
      if ((url.pathname === "/api/login" || url.pathname === "/api/registro") && limitado(req.socket.remoteAddress || "?")) return send(429, { error: "Demasiados intentos. Probá en unos minutos." });

      try {
        const out = await r.fn({ req, body, params: r.params, query: Object.fromEntries(url.searchParams), usuario, token });
        const headers = { ...(out.headers || {}) };
        if ("sesion" in out) headers["Set-Cookie"] = cookieSesion(out.sesion, segura);
        if (out.text != null) { res.writeHead(out.status || 200, { "Content-Type": out.type || "text/plain", "Cache-Control": "no-store", ...headers }); return res.end(out.text); }
        return send(out.status || 200, out.json, headers);
      } catch (e) {
        if (e instanceof HttpError) return send(e.status, { error: e.message });
        console.error(e);
        return send(500, { error: "Error interno" });
      }
    }

    if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; return res.end(); }
    // Archivos de la app. Es una app de una sola página: cualquier otra ruta devuelve index.html.
    const nombre = url.pathname.replace(/^\/+/, "");
    const permitido = /^[\w-]+\.(css|js|svg|webp|png|ico)$/.test(nombre);
    const archivoWeb = permitido ? nombre : "index.html";
    try {
      const data = await readFile(join(root, "web", archivoWeb));
      res.setHeader("Content-Type", TYPES[extname(archivoWeb)] || "application/octet-stream");
      res.setHeader("Cache-Control", "no-cache");
      if (archivoWeb === "index.html") res.setHeader("Content-Security-Policy", "default-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      res.statusCode = 404; res.end("No encontrado");
    }
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PORT = Number(process.env.PORT) || 3100;
  const HOST = process.env.HOST || "0.0.0.0";
  const server = createServer(crearApp());
  server.listen(PORT, HOST, () => console.log(`AulaPlan en http://localhost:${PORT}`));
  for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => server.close(() => process.exit(0)));
}
