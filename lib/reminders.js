// Revisa el calendario y manda un recordatorio por WhatsApp a cada turno que empieza
// dentro de las próximas REMINDER_HOURS horas (24 por defecto). Marca cada evento
// en Google Calendar para no mandar el mismo recordatorio dos veces.
import { calendarEnabled, allCalendars, listEvents, patchEvent } from "./google-calendar.js";
import { whatsappEnabled, normalizePhone, sendTemplate } from "./whatsapp.js";
import { localParts, dayLabel, hm, TZ } from "./tz.js";
import { plan, loadConfig } from "./negocio.js";
import { emailEnabled } from "./email.js";
import { emailRemindersOn, emailOf, mailRecordatorio, turnoFromEvent } from "./mail-turnos.js";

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

const DONE = ["sent", "failed", "off"];

export async function runReminders({ now = new Date(), log = console } = {}) {
  const waOn = whatsappEnabled() && plan().recordatorios;
  const mailOn = emailRemindersOn();
  if (!calendarEnabled() || (!whatsappEnabled() && !emailEnabled())) return { skipped: "Falta configurar Google Calendar, WhatsApp o el mail" };
  if (!waOn && !mailOn) return { skipped: "El plan contratado no incluye recordatorios" };
  if (running) return { skipped: "Ya hay una revisión en curso" };
  running = true;
  const hours = Number(process.env.REMINDER_HOURS) || 24;
  const tz = TZ();
  const from = new Date(now.getTime() + 30 * 60000); // no avisar turnos que empiezan en menos de 30 min
  const to = new Date(now.getTime() + hours * 3600000);
  const result = { checked: 0, sent: 0, failed: 0, withoutPhone: 0, emailSent: 0, emailFailed: 0 };
  const cfg = loadConfig();
  try {
    for (const cal of allCalendars()) {
      const events = await listEvents(cal.id, from, to);
      for (const e of events) {
        if (e.status === "cancelled" || !e.start || !e.start.dateTime) continue;
        const priv = (e.extendedProperties && e.extendedProperties.private) || {};
        const waDue = waOn && !DONE.includes(priv.reminder);
        const email = mailOn && !DONE.includes(priv.emailReminder) ? emailOf(e) : null;
        if (!waDue && !email) continue;
        result.checked++;
        const patch = {};

        if (waDue) {
          const rawPhone = phoneOf(e);
          const phone = rawPhone && normalizePhone(rawPhone);
          if (!phone) result.withoutPhone++;
          else {
            const when = localParts(new Date(e.start.dateTime), tz);
            const params = [clientOf(e) || "¡hola!", process.env.BUSINESS_NAME || cfg.nombre, dayLabel(when.day), hm(when.minutes), serviceOf(e)];
            try {
              const id = await sendTemplate(phone, params);
              Object.assign(patch, { reminder: "sent", reminderAt: new Date().toISOString(), reminderMsg: id || "" });
              result.sent++;
              log.log("Recordatorio por WhatsApp enviado:", e.id, dayLabel(when.day), hm(when.minutes));
            } catch (err) {
              const attempts = (Number(priv.reminderAttempts) || 0) + 1;
              result.failed++;
              log.error("No se pudo enviar el recordatorio por WhatsApp de", e.id, "-", err.message);
              Object.assign(patch, { reminder: err.permanent || attempts >= 3 ? "failed" : "pending", reminderAttempts: String(attempts), reminderError: String(err.message).slice(0, 200) });
            }
          }
        }

        if (email) {
          try {
            await mailRecordatorio(cfg, { ...turnoFromEvent(e), servicio: serviceOf(e), cliente: clientOf(e) });
            Object.assign(patch, { emailReminder: "sent", emailReminderAt: new Date().toISOString() });
            result.emailSent++;
            log.log("Recordatorio por mail enviado:", e.id);
          } catch (err) {
            const attempts = (Number(priv.emailReminderAttempts) || 0) + 1;
            result.emailFailed++;
            log.error("No se pudo enviar el recordatorio por mail de", e.id, "-", err.message);
            Object.assign(patch, { emailReminder: err.permanent || attempts >= 3 ? "failed" : "pending", emailReminderAttempts: String(attempts), emailReminderError: String(err.message).slice(0, 200) });
          }
        }

        if (Object.keys(patch).length) {
          try { await patchEvent(cal.id, e.id, { extendedProperties: { private: { ...priv, ...patch } } }); }
          catch (e2) { log.error("No se pudo marcar el evento", e.id, "-", e2.message); }
        }
      }
    }
  } finally {
    running = false;
  }
  return result;
}
