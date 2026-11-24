// POST /api/negocio { negocio: {...} } -> guarda los datos del negocio (requiere sesión del panel).
// En Docker se guardan en data/negocio.json. En Vercel no se puede escribir en disco:
// responde 409 con el JSON listo para pegar en la variable NEGOCIO_JSON.
import { saveConfig } from "../lib/negocio.js";
import { hasSession } from "../lib/panel-auth.js";
import { readBody } from "../lib/http.js";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  if (req.method !== "POST") { res.setHeader("Allow", "POST"); return res.status(405).json({ error: "Método no permitido" }); }
  if (!hasSession(req)) return res.status(401).json({ error: "La sesión venció. Volvé a ingresar." });
  const body = readBody(req);
  if (!body || !body.negocio || typeof body.negocio !== "object") return res.status(400).json({ error: "Pedido inválido" });
  if (JSON.stringify(body.negocio).length > 400000) return res.status(413).json({ error: "Los datos son demasiado grandes. Probá con un logo más liviano." });
  try {
    const cfg = saveConfig(body.negocio);
    return res.status(200).json({ ok: true, negocio: cfg });
  } catch (e) {
    if (e.user) return res.status(400).json({ error: e.message });
    if (e.code === "READONLY") return res.status(409).json({ error: e.message, readonly: true, json: JSON.stringify(e.cfg) });
    console.error("Guardar negocio:", e.message);
    return res.status(500).json({ error: "No se pudieron guardar los datos. Revisá que la carpeta data/ se pueda escribir." });
  }
}
