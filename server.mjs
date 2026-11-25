// Servidor de la demo (para tu computadora o para Docker): node server.mjs
// Sirve index.html y los archivos públicos, y responde /api/chat con la misma
// función que usa Vercel. Lee la configuración de las variables de entorno
// o, si existe, del archivo .env.
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { extname, join, normalize, dirname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));

if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const ROUTES = {};
for (const name of ["chat", "config", "turnos", "negocio", "reminders", "panel"]) ROUTES["/api/" + name] = (await import(`./api/${name}.js`)).default;
const { runReminders } = await import("./lib/reminders.js");
const { calendarEnabled, agendaKind } = await import("./lib/agenda.js");
const { whatsappEnabled } = await import("./lib/whatsapp.js");
const { emailEnabled } = await import("./lib/email.js");
const { plan, loadConfig, isExample } = await import("./lib/negocio.js");

const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".webp": "image/webp", ".ico": "image/x-icon" };
const PUBLIC = new Set(["index.html", "panel.html"]); // archivos sueltos que se pueden servir
const PAGES = { "/": "index.html", "/panel": "panel.html", "/panel/": "panel.html" };
const PUBLIC_DIRS = ["assets"];                    // carpetas públicas
const PORT = Number(process.env.PORT) || 3000;
const MAX_BODY = 500000; // bytes: alcanza para los datos del negocio con logo (hasta 400 KB, ver api/negocio.js)
const HOST = process.env.HOST || "0.0.0.0";

const server = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  const url = new URL(req.url, "http://localhost");

  if (url.pathname === "/healthz") { res.setHeader("Content-Type", "text/plain"); return res.end("ok"); }

  const handler = ROUTES[url.pathname];
  if (handler) {
    // Se juntan los bytes y se pasan a texto al final, para no cortar letras como "ñ" o "á" entre pedazos.
    const chunks = []; let size = 0, tooBig = false;
    for await (const chunk of req) { size += chunk.length; if (size > MAX_BODY) { tooBig = true; break; } chunks.push(chunk); }
    const raw = Buffer.concat(chunks).toString("utf8");
    const shim = {
      status(code) { res.statusCode = code; return shim; },
      setHeader(k, v) { res.setHeader(k, v); return shim; },
      json(obj) { res.setHeader("Content-Type", "application/json; charset=utf-8"); res.end(JSON.stringify(obj)); return shim; },
    };
    if (tooBig) return shim.status(413).json({ error: "El pedido es demasiado grande" });
    let body = null; try { body = raw ? JSON.parse(raw) : null; } catch {}
    const query = Object.fromEntries(url.searchParams);
    try { return await handler({ method: req.method, url: req.url, query, headers: req.headers, socket: req.socket, body }, shim); }
    catch (e) { console.error(e); if (!res.headersSent) return shim.status(500).json({ error: "Error interno" }); return; }
  }

  if (req.method !== "GET" && req.method !== "HEAD") { res.statusCode = 405; return res.end(); }
  let rel;
  try { rel = normalize(decodeURIComponent(PAGES[url.pathname] ? "/" + PAGES[url.pathname] : url.pathname)).replace(/^[/\\]+/, ""); }
  catch { res.statusCode = 400; return res.end("Pedido inválido"); }
  const allowed = PUBLIC.has(rel) || PUBLIC_DIRS.some((d) => rel.startsWith(d + sep) || rel.startsWith(d + "/"));
  if (!allowed || rel.includes("..")) { res.statusCode = 404; return res.end("No encontrado"); }
  try {
    const data = await readFile(join(root, rel));
    res.setHeader("Content-Type", TYPES[extname(rel).toLowerCase()] || "application/octet-stream");
    res.setHeader("Cache-Control", rel.endsWith(".html") ? "no-cache" : "public, max-age=86400");
    if (rel === "panel.html") res.setHeader("X-Robots-Tag", "noindex");
    res.end(req.method === "HEAD" ? undefined : data);
  } catch {
    res.statusCode = 404; res.end("No encontrado");
  }
});

let reminderTimer = null;
server.listen(PORT, HOST, () => {
  console.log("Demo en http://localhost:" + PORT + (process.env.QWEN_API_KEY && plan().ia ? " (IA con Qwen activada)" : " (sin IA: modo con botones)"));
  console.log("Negocio: " + loadConfig().nombre + (isExample() ? " (datos de ejemplo: cargá los reales en /panel → Mi negocio)" : "") + " · plan " + plan().nombre);
  console.log("Agenda: " + ({ google: "Google Calendar", archivo: "propia, en data/turnos.json", redis: "propia, en Redis" }[agendaKind()] || "no configurada (no se pueden reservar turnos)"));
  const canales = [whatsappEnabled() && "WhatsApp", emailEnabled() && "mail"].filter(Boolean);
  if (calendarEnabled() && canales.length && plan().recordatorios) {
    const every = Math.max(1, Number(process.env.REMINDER_CHECK_MINUTES) || 5);
    const tick = () => runReminders().then((r) => { if (r && (r.sent || r.failed)) console.log("Recordatorios:", JSON.stringify(r)); })
      .catch((e) => console.error("Recordatorios:", e.message));
    setTimeout(tick, 10000);
    reminderTimer = setInterval(tick, every * 60000);
    console.log(`Recordatorios por ${canales.join(" y ")}: activos (${Number(process.env.REMINDER_HOURS) || 24} h antes, revisión cada ${every} min)`);
  } else {
    console.log("Recordatorios: desactivados (falta la agenda, WhatsApp o el mail, o el plan no los incluye)");
  }
});
for (const sig of ["SIGTERM", "SIGINT"]) process.on(sig, () => { clearInterval(reminderTimer); server.close(() => process.exit(0)); });
