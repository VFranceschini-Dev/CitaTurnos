// Revisa el calendario y manda un recordatorio por WhatsApp a cada turno que empieza
// dentro de las próximas REMINDER_HOURS horas (24 por defecto). Marca cada evento
// en Google Calendar para no mandar el mismo recordatorio dos veces.
import { calendarEnabled, allCalendars, listEvents, patchEvent } from "./google-calendar.js";
import { whatsappEnabled, normalizePhone, sendTemplate } from "./whatsapp.js";
import { localParts, dayLabel, hm, TZ } from "./tz.js";
import { plan, loadConfig } from "./negocio.js";

let running = false;

/** Celular del evento: el que guardó el asistente o una línea "Tel: ..." en la descripción. */
export function phoneOf(event) {
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  if (p.phone) return p.phone;
  const m = /(?:tel|tel[eé]fono|cel|celular|whatsapp|wsp)\s*[:.]?\s*(\+?[\d][\d\s\-().]{6,20}\d)/i.exec(event.description || "");
  return m ? m[1] : null;
}
export function clientOf(event) {
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  if (p.cliente) return p.cliente;
  const m = /cliente\s*:\s*([^\n]{1,40})/i.exec(event.description || "");
  return m ? m[1].trim() : "";
}
export function serviceOf(event) {
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  if (p.servicio) return p.servicio;
  return String(event.summary || "").replace(/\[[^\]]*\]/g, "").split("·")[0].trim() || "tu turno";
}

export async function runReminders({ now = new Date(), log = console } = {}) {
  if (!calendarEnabled() || !whatsappEnabled()) return { skipped: "Falta configurar Google Calendar o WhatsApp" };
  if (!plan().recordatorios) return { skipped: "El plan contratado no incluye recordatorios por WhatsApp" };
  if (running) return { skipped: "Ya hay una revisión en curso" };
  running = true;
  const hours = Number(process.env.REMINDER_HOURS) || 24;
  const tz = TZ();
  const from = new Date(now.getTime() + 30 * 60000); // no avisar turnos que empiezan en menos de 30 min
  const to = new Date(now.getTime() + hours * 3600000);
  const result = { checked: 0, sent: 0, failed: 0, withoutPhone: 0 };
  try {
    for (const cal of allCalendars()) {
      const events = await listEvents(cal.id, from, to);
      for (const e of events) {
        if (e.status === "cancelled" || !e.start || !e.start.dateTime) continue;
        const priv = (e.extendedProperties && e.extendedProperties.private) || {};
        if (priv.reminder === "sent" || priv.reminder === "failed" || priv.reminder === "off") continue;
        result.checked++;
        const rawPhone = phoneOf(e);
        const phone = rawPhone && normalizePhone(rawPhone);
        if (!phone) { result.withoutPhone++; continue; }
        const when = localParts(new Date(e.start.dateTime), tz);
        const params = [clientOf(e) || "¡hola!", process.env.BUSINESS_NAME || loadConfig().nombre, dayLabel(when.day), hm(when.minutes), serviceOf(e)];
        try {
          const id = await sendTemplate(phone, params);
          await patchEvent(cal.id, e.id, { extendedProperties: { private: { ...priv, reminder: "sent", reminderAt: new Date().toISOString(), reminderMsg: id || "" } } });
          result.sent++;
          log.log("Recordatorio enviado:", e.id, dayLabel(when.day), hm(when.minutes));
        } catch (err) {
          const attempts = (Number(priv.reminderAttempts) || 0) + 1;
          const final = err.permanent || attempts >= 3;
          result.failed++;
          log.error("No se pudo enviar el recordatorio de", e.id, "-", err.message);
          try {
            await patchEvent(cal.id, e.id, { extendedProperties: { private: { ...priv, reminder: final ? "failed" : "pending", reminderAttempts: String(attempts), reminderError: String(err.message).slice(0, 200) } } });
          } catch (e2) { log.error("Tampoco se pudo marcar el evento:", e2.message); }
        }
      }
    }
  } finally {
    running = false;
  }
  return result;
}
