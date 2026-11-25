// Mails que recibe el cliente: confirmación al reservar, recordatorio antes del turno y aviso de cancelación.
// Todos llevan la invitación de calendario, así el turno aparece (o desaparece) del Google Calendar del cliente.
import { emailEnabled, sendMail, turnoIcs } from "./email.js";
import { localParts, dayLabel, hm, TZ } from "./tz.js";
import { plan } from "./negocio.js";

export const emailRemindersOn = () => emailEnabled() && plan().recordatorios;

/** Mail del cliente guardado en el evento (por Cita o a mano con "Email: ..." en la descripción). */
export function emailOf(event) {
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  if (p.email) return p.email;
  const m = /(?:e-?mail|correo|mail)\s*[:.]?\s*([^\s@<>]+@[^\s@<>]+\.[a-z]{2,})/i.exec(event.description || "");
  return m ? m[1].toLowerCase() : null;
}

const uidOf = (eventId) => eventId + "@citabot";

function details(cfg, t) {
  const when = localParts(t.start, TZ());
  return {
    cuando: dayLabel(when.day) + " a las " + hm(when.minutes),
    lineas: [
      "Servicio: " + t.servicio,
      opt(t.profesional, "Con: " + t.profesional),
      "Día: " + dayLabel(when.day) + " a las " + hm(when.minutes),
      opt(cfg.direccion, "Dirección: " + cfg.direccion),
      opt(t.codigo, "Código de reserva: " + t.codigo),
    ].filter((x) => x != null),
  };
}

function ics(cfg, t, method, sequence) {
  return turnoIcs({
    uid: uidOf(t.eventId), start: t.start, end: t.end, method, sequence,
    summary: t.servicio + " en " + cfg.nombre,
    description: [t.profesional && "Con " + t.profesional, t.codigo && "Código de reserva: " + t.codigo, cfg.cancelacion].filter(Boolean).join("\n"),
    location: cfg.direccion, organizerName: cfg.nombre, attendee: t.email, alarmMinutes: 60,
  });
}

const usted = (cfg) => cfg.tono === "usted";
// Arma el texto: las líneas null se omiten, "" deja una línea en blanco.
const join = (arr) => arr.filter((x) => x != null).join("\n");
const opt = (cond, text) => (cond ? text : null);
const firma = (cfg) => join(["", cfg.nombre, opt(cfg.whatsapp, "WhatsApp: " + cfg.whatsapp), opt(cfg.direccion, cfg.direccion)]);

/** t = { eventId, email, cliente, servicio, profesional, start, end, codigo, sena } */
export async function mailConfirmacion(cfg, t) {
  const d = details(cfg, t);
  const text = join([
    "Hola " + (t.cliente || "") + ",",
    "",
    (usted(cfg) ? "Su turno quedó reservado:" : "¡Tu turno quedó reservado!"),
    "",
    ...d.lineas,
    opt(t.sena, "Seña: " + t.sena),
    "",
    usted(cfg) ? "Con la invitación adjunta puede agregarlo a su calendario. Guarde el código de reserva por si necesita cancelar." : "Con la invitación adjunta lo podés agregar a tu calendario. Guardá el código de reserva por si necesitás cancelar.",
    opt(cfg.cancelacion, "Cancelaciones: " + cfg.cancelacion),
    firma(cfg),
  ]);
  await sendMail({ to: t.email, subject: "Turno reservado: " + t.servicio + " el " + d.cuando, text, ics: ics(cfg, t, "REQUEST", 0), fromName: cfg.nombre });
}

export async function mailRecordatorio(cfg, t) {
  const d = details(cfg, t);
  const text = join([
    "Hola " + (t.cliente || "") + ",",
    "",
    (usted(cfg) ? "Le recordamos su turno:" : "Te recordamos tu turno:"),
    "",
    ...d.lineas,
    "",
    usted(cfg) ? "Si no puede venir, por favor avísenos." : "Si no podés venir, avisanos.",
    opt(cfg.cancelacion, "Cancelaciones: " + cfg.cancelacion),
    firma(cfg),
  ]);
  await sendMail({ to: t.email, subject: "Recordatorio: " + t.servicio + " el " + d.cuando, text, ics: ics(cfg, t, "REQUEST", 0), fromName: cfg.nombre });
}

export async function mailCancelacion(cfg, t) {
  const d = details(cfg, t);
  const text = join([
    "Hola " + (t.cliente || "") + ",",
    "",
    (usted(cfg) ? "Su turno de " : "Tu turno de ") + t.servicio + " del " + d.cuando + " quedó cancelado.",
    "",
    usted(cfg) ? "Si quiere reservar otro, puede hacerlo desde nuestra página." : "Si querés reservar otro, lo podés hacer desde nuestra página.",
    firma(cfg),
  ]);
  await sendMail({ to: t.email, subject: "Turno cancelado: " + t.servicio + " el " + d.cuando, text, ics: ics(cfg, t, "CANCEL", 1), fromName: cfg.nombre });
}

/** Datos de un evento de Google Calendar en el formato que usan los mails. */
export function turnoFromEvent(event) {
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  const start = new Date(event.start.dateTime || event.start.date);
  const end = new Date(event.end.dateTime || event.end.date);
  const staff = /\[([^\]]{1,30})\]/.exec(event.summary || "");
  return {
    eventId: event.id, email: emailOf(event), cliente: p.cliente || "",
    servicio: p.servicio || String(event.summary || "Turno").replace(/\[[^\]]*\]/g, "").split("·")[0].trim() || "Turno",
    profesional: staff ? staff[1].trim() : "", start, end, codigo: p.code || "",
  };
}
