// GET/POST /api/reminders  -> revisa el calendario y envía los recordatorios pendientes.
// En Docker no hace falta: server.mjs lo corre solo cada pocos minutos.
// Sirve para un cron externo (o Vercel Cron). Requiere el encabezado
// "Authorization: Bearer <CRON_SECRET>".
import { timingSafeEqual } from "node:crypto";
import { runReminders } from "../lib/reminders.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const secret = process.env.CRON_SECRET;
  if (!secret) return res.status(404).json({ error: "No disponible" });
  const got = Buffer.from(String(req.headers.authorization || ""));
  const want = Buffer.from("Bearer " + secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return res.status(401).json({ error: "No autorizado" });
  try {
    return res.status(200).json(await runReminders());
  } catch (e) {
    console.error("Recordatorios:", e.message);
    return res.status(502).json({ error: "Falló la revisión de recordatorios" });
  }
}
