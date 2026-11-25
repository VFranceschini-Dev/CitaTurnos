// GET /api/config -> datos públicos del negocio y qué funciones están activas.
import { calendarEnabled } from "../lib/google-calendar.js";
import { whatsappEnabled } from "../lib/whatsapp.js";
import { emailEnabled } from "../lib/email.js";
import { loadConfig, plan, isExample, horariosTexto, senaPolicy, senaFor } from "../lib/negocio.js";
import { TZ } from "../lib/tz.js";

export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Método no permitido" }); }
  const cfg = loadConfig(), p = plan(), calendar = calendarEnabled();
  return res.status(200).json({
    ai: Boolean(process.env.QWEN_API_KEY) && p.ia,
    calendar,
    whatsapp: calendar && whatsappEnabled() && p.recordatorios,
    email: calendar && emailEnabled(),
    emailReminders: calendar && emailEnabled() && p.recordatorios,
    reminderHours: Number(process.env.REMINDER_HOURS) || 24,
    timezone: TZ(),
    plan: { id: p.id, nombre: p.nombre, maxStaff: p.maxStaff, ia: p.ia, recordatorios: p.recordatorios },
    ejemplo: isExample(),
    negocio: {
      ...cfg,
      horariosTexto: horariosTexto(cfg),
      senaTexto: senaPolicy(cfg),
      servicios: cfg.servicios.map((s) => ({ ...s, sena: senaFor(cfg, s) })),
    },
  });
}
