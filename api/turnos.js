// POST /api/turnos  — lo usa la página en el modo con botones (sin IA).
//   { action: "disponibilidad", servicio, fecha?, profesional? }
//   { action: "reservar", servicio, fecha, hora, profesional?, nombre, telefono }
//   { action: "cancelar", codigo }
//   { action: "derivar", motivo, cliente?, telefono? }
import { loadConfig } from "../lib/negocio.js";
import { availability, book, cancel, handoff } from "../lib/turnos.js";
import { clientIp, limited, readBody } from "../lib/http.js";

const ACTIONS = { disponibilidad: (cfg, b) => availability(cfg, b), reservar: book, cancelar: cancel, derivar: handoff };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
  const ip = clientIp(req);
  if (await limited("turnos:" + ip, 120, 10 * 60000)) return res.status(429).json({ error: "Demasiadas consultas. Probá en unos minutos." });
  const body = readBody(req);
  const fn = body && ACTIONS[body.action];
  if (!fn) return res.status(400).json({ error: "Pedido inválido" });
  try {
    return res.status(200).json(await fn(loadConfig(), body, ip));
  } catch (e) {
    if (e.user) return res.status(e.status || 400).json({ error: e.message });
    console.error("Turnos:", e.message);
    return res.status(502).json({ error: "No se pudo conectar con la agenda. Probá de nuevo en un rato." });
  }
}
