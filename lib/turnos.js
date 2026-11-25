// Lógica de turnos del lado del servidor: disponibilidad, reserva, cancelación y derivación a una persona.
// La usan el chat con IA (api/chat.js) y el modo con botones (api/turnos.js).
// Precios, duraciones y horarios salen siempre de los datos del negocio, nunca de lo que mande el navegador.
import { randomBytes } from "node:crypto";
import { calendarEnabled, calendarFor, busyBlocks, insertEvent, deleteEvent, findByCode } from "./agenda.js";
import { whatsappEnabled, normalizePhone } from "./whatsapp.js";
import { limited } from "./http.js";
import { emailEnabled, normalizeEmail } from "./email.js";
import { emailRemindersOn, mailConfirmacion, mailCancelacion, turnoFromEvent } from "./mail-turnos.js";
import { localParts, zonedToDate, nextDay, isDay, hm, dayLabel, TZ } from "./tz.js";
import { plan, rangesFor, findService, findStaff, staffIdForTag, senaFor, money, parseHM } from "./negocio.js";

/** Error que se le puede mostrar al cliente (o devolver a la IA) tal cual. */
export class UserError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; this.user = true; }
}

const remindersOn = () => whatsappEnabled() && plan().recordatorios;
const requireCalendar = () => { if (!calendarEnabled()) throw new UserError("La agenda online todavía no está conectada. Pedile al cliente que escriba al negocio.", 503); };

/** Días (YYYY-MM-DD) con atención dentro de la ventana de reservas. */
export function openDays(cfg, now = new Date()) {
  let day = localParts(now, TZ()).day;
  const out = [];
  for (let i = 0; i < cfg.diasAgenda; i++) { if (rangesFor(cfg, day).length) out.push(day); day = nextDay(day); }
  return out;
}

function affects(cfg, block, staffId) {
  if (block.staff == null) return true;
  const id = staffIdForTag(cfg, block.staff);
  return id == null || id === staffId; // etiqueta desconocida: ocupa a todo el equipo
}
/** ¿El turno del bloque b se creó antes que el evento ev? (con desempate por id, para que siempre gane uno solo) */
function olderThan(b, ev) {
  const tb = Date.parse(b.created || ""), te = Date.parse(ev.created || "");
  if (Number.isFinite(tb) && Number.isFinite(te) && tb !== te) return tb < te;
  return String(b.id) < String(ev.id);
}
const isFree = (cfg, blocks, day, staffId, start, dur) =>
  !blocks.some((b) => b.day === day && affects(cfg, b, staffId) && start < b.start + b.dur && b.start < start + dur);

function earliest(cfg, now) { const p = localParts(new Date(now.getTime() + cfg.anticipacion * 60000), TZ()); return p; }
const tooSoon = (limit, day, start) => day < limit.day || (day === limit.day && start < limit.minutes);

function slots(cfg, blocks, svc, day, staffIds, limit) {
  const out = [];
  for (const [a, b] of rangesFor(cfg, day)) {
    for (let t = a; t + svc.dur <= b; t += cfg.intervalo) {
      if (tooSoon(limit, day, t)) continue;
      const who = staffIds.filter((id) => isFree(cfg, blocks, day, id, t, svc.dur));
      if (who.length) out.push({ start: t, who });
    }
  }
  return out;
}

function pickService(cfg, servicio, profesional) {
  const svc = findService(cfg, servicio);
  if (!svc) throw new UserError("Servicio desconocido. Opciones: " + cfg.servicios.map((s) => s.id + " (" + s.nombre + ")").join(", "));
  let st = null;
  if (profesional && String(profesional).trim()) {
    st = findStaff(cfg, profesional);
    if (!st) throw new UserError("No hay nadie con ese nombre en el equipo. Equipo: " + cfg.staff.map((p) => p.nombre).join(", "));
    if (!svc.staff.includes(st.id)) throw new UserError(st.nombre + " no hace " + svc.nombre + ". Lo hacen: " + svc.staff.map((id) => findStaff(cfg, id).nombre).join(", "));
  }
  return { svc, st };
}

/** Horarios libres para un servicio. Sin fecha: los primeros días con lugar. */
export async function availability(cfg, { servicio, fecha, profesional } = {}) {
  requireCalendar();
  const { svc, st } = pickService(cfg, servicio, profesional);
  const days = openDays(cfg);
  if (!days.length) return { servicio: svc.nombre, aviso: "No hay días con atención cargados en la agenda." };
  let list = days;
  if (fecha) {
    if (!days.includes(String(fecha).trim())) return { servicio: svc.nombre, aviso: "Ese día no hay atención o está fuera de la agenda. Días con atención: " + days.map((d) => d + " (" + dayLabel(d) + ")").join(", ") };
    list = [String(fecha).trim()];
  }
  const blocks = await busyBlocks(list[0], list[list.length - 1]);
  const limit = earliest(cfg, new Date());
  const team = st ? [st.id] : svc.staff;
  const out = [];
  for (const d of list) {
    const sl = slots(cfg, blocks, svc, d, team, limit);
    if (sl.length) out.push({ fecha: d, dia: dayLabel(d), horarios: sl.slice(0, 10).map((s) => ({ hora: hm(s.start), profesionales: s.who.map((id) => findStaff(cfg, id).nombre) })) });
    if (!fecha && out.length >= 3) break;
  }
  return { servicio: svc.nombre, servicio_id: svc.id, duracion_min: svc.dur, precio: money(svc.precio), dias: out.length ? out : "Sin lugar en esos días" };
}

/**
 * Reserva un turno. Con { manual: true } lo carga el dueño desde el panel: no se aplican el límite de
 * reservas, la ventana de días, el horario de atención ni la grilla (puede anotar a alguien fuera de hora).
 */
export async function book(cfg, args, ip, { manual = false } = {}) {
  requireCalendar();
  if (!manual && await limited("book:" + ip, Number(process.env.BOOK_RATE_LIMIT) || 10, 60 * 60000)) throw new UserError("Se hicieron demasiadas reservas desde esta conexión. Probá más tarde.", 429);
  const { svc, st } = pickService(cfg, args.servicio, args.profesional);
  const fecha = String(args.fecha || "").trim();
  const start = parseHM(String(args.hora || "").trim().padStart(5, "0"));
  const nombre = String(args.nombre || "").trim().slice(0, 40);
  const telRaw = String(args.telefono || "").trim().slice(0, 30);
  const mailRaw = String(args.email || "").trim();
  const noMail = /^(no|-|ninguno|no tengo|sin mail)$/i.test(mailRaw);
  const email = mailRaw && !noMail ? normalizeEmail(mailRaw) : null;
  if (!isDay(fecha) || (!manual && !openDays(cfg).includes(fecha))) throw new UserError("Ese día no hay atención o está fuera de la agenda.");
  if (start == null || start + svc.dur > 1440) throw new UserError("Hora inválida, usá HH:MM.");
  if (!manual) {
    const range = rangesFor(cfg, fecha).find(([a, b]) => start >= a && start + svc.dur <= b);
    if (!range) throw new UserError("Ese horario está fuera del horario de atención.");
    if ((start - range[0]) % cfg.intervalo !== 0) throw new UserError("Los turnos empiezan cada " + cfg.intervalo + " minutos desde las " + hm(range[0]) + ". Consultá la disponibilidad y elegí uno de esos horarios.");
    if (tooSoon(earliest(cfg, new Date()), fecha, start)) throw new UserError("Ese horario ya pasó o está muy cerca. Elegí otro.");
  }
  if (!nombre) throw new UserError("Falta el nombre del cliente.");
  const phone = telRaw ? normalizePhone(telRaw) : null;
  if (telRaw && !phone) throw new UserError("Revisá el celular: tiene que incluir la característica, por ejemplo 351 1234567.");
  if (mailRaw && !noMail && !email) throw new UserError("Revisá el mail: tiene que ser del estilo nombre@gmail.com.");
  if (!manual && remindersOn() && !phone) throw new UserError("Falta el celular del cliente (con característica) para mandarle el recordatorio por WhatsApp.");

  const tz = TZ();
  const blocks = await busyBlocks(fecha, fecha, tz);
  const who = (st ? [st.id] : svc.staff).find((id) => isFree(cfg, blocks, fecha, id, start, svc.dur));
  if (!who) throw new UserError(manual ? (st ? st.nombre + " ya tiene algo en ese horario." : "No hay nadie libre en ese horario.") : "Ese horario ya no está libre. Consultá la disponibilidad de nuevo.", 409);
  const staff = findStaff(cfg, who);
  const sena = senaFor(cfg, svc);
  const code = "CB-" + randomBytes(3).toString("hex").toUpperCase();
  const startDate = zonedToDate(fecha, start, tz);
  const endDate = new Date(startDate.getTime() + svc.dur * 60000);
  const reminder = Boolean(phone && remindersOn());
  const emailReminder = Boolean(email && emailRemindersOn());

  const ev = await insertEvent(calendarFor(who), {
    summary: `${svc.nombre} · ${nombre} [${staff.nombre}]`,
    description: [
      "Cliente: " + nombre,
      phone ? "Tel: +" + phone : "Tel: (no informado)",
      ...(email ? ["Email: " + email] : []),
      "Servicio: " + svc.nombre,
      "Precio: " + money(svc.precio) + (sena ? " (seña " + money(sena) + ")" : ""),
      "Código de reserva: " + code,
      "",
      manual ? "Cargado desde el panel de CitaBot" : "Reservado por Cita, la asistente de CitaBot (VLF Soluciones IT)",
    ].join("\n"),
    start: { dateTime: startDate.toISOString(), timeZone: tz },
    end: { dateTime: endDate.toISOString(), timeZone: tz },
    extendedProperties: { private: {
      vlf: "1", staff: who, code, cliente: nombre, servicio: svc.nombre, servicioId: svc.id,
      precio: String(svc.precio), sena: String(sena), phone: phone || "", reminder: reminder ? "pending" : "off",
      email: email || "", emailReminder: emailReminder ? "pending" : "off",
      ...(manual ? { origen: "panel" } : {}),
    } },
  });

  // Dos reservas casi simultáneas pueden pasar las dos la revisión de arriba. Después de guardar
  // se vuelve a mirar la agenda: si hay un choque, se queda el turno que se creó primero.
  const after = await busyBlocks(fecha, fecha, tz);
  const loses = after.some((b) => b.id !== ev.id && b.day === fecha && affects(cfg, b, who)
    && start < b.start + b.dur && b.start < start + svc.dur
    && (!b.cita || olderThan(b, ev)));
  if (loses) {
    try { await deleteEvent(calendarFor(who), ev.id); }
    catch (e) { if (e.status !== 404 && e.status !== 410) console.error("No se pudo borrar el turno duplicado", ev.id, e.message); }
    throw new UserError("Ese horario se acaba de ocupar. Consultá la disponibilidad de nuevo.", 409);
  }

  // Mail de confirmación con la invitación de calendario. Si falla, el turno igual queda reservado.
  let mailOk = false;
  if (email && emailEnabled()) {
    try {
      await mailConfirmacion(cfg, { eventId: ev.id, email, cliente: nombre, servicio: svc.nombre, profesional: staff.nombre, start: startDate, end: endDate, codigo: code,
        sena: sena ? money(sena) + ", se paga por " + cfg.sena.pago + ", " + cfg.sena.plazo : "" });
      mailOk = true;
    } catch (e) { console.error("No se pudo mandar el mail de confirmación de", ev.id, "-", e.message); }
  }
  const avisos = [reminder && "WhatsApp", emailReminder && "mail"].filter(Boolean);

  return {
    ok: true, codigo: code, eventId: ev.id, servicio: svc.nombre, fecha, dia: dayLabel(fecha), hora: hm(start), profesional: staff.nombre,
    precio: money(svc.precio),
    sena: sena ? money(sena) + ", se paga por " + cfg.sena.pago + ", " + cfg.sena.plazo : "no requiere seña",
    recordatorio: avisos.length ? "Le llega un recordatorio por " + avisos.join(" y por ") + " " + (Number(process.env.REMINDER_HOURS) || 24) + " h antes del turno" : "Sin recordatorio automático",
    email: mailOk ? "Le mandamos la confirmación a " + email + ", con la invitación para agregar el turno a su calendario" : email ? "No se pudo mandar el mail de confirmación" : "Sin mail",
  };
}

const plazoTexto = (min) => (min % 1440 === 0 ? (min / 1440 === 1 ? "1 día" : min / 1440 + " días") : min % 60 === 0 ? (min / 60 === 1 ? "1 hora" : min / 60 + " horas") : min + " minutos");

/** Bloquea un horario desde el panel (vacaciones, trámite, almuerzo...). Sin profesional, bloquea a todo el equipo. */
export async function blockTime(cfg, { fecha, desde, hasta, profesional, motivo }) {
  requireCalendar();
  const day = String(fecha || "").trim();
  const a = parseHM(String(desde || "").trim().padStart(5, "0")), b = parseHM(String(hasta || "").trim().padStart(5, "0"));
  if (!isDay(day)) throw new UserError("Elegí el día.");
  if (a == null || b == null || b <= a) throw new UserError("Revisá las horas: la de fin tiene que ser después de la de inicio.");
  const st = profesional ? findStaff(cfg, profesional) : null;
  if (profesional && !st) throw new UserError("No hay nadie con ese nombre en el equipo.");
  const m = String(motivo || "").trim().slice(0, 80) || "Horario bloqueado";
  const tz = TZ();
  return insertEvent(calendarFor(st && st.id), {
    summary: "Bloqueado: " + m + (st ? " [" + st.nombre + "]" : ""),
    description: "Cargado desde el panel de CitaBot",
    start: { dateTime: zonedToDate(day, a, tz).toISOString(), timeZone: tz },
    end: { dateTime: zonedToDate(day, b, tz).toISOString(), timeZone: tz },
    extendedProperties: { private: { origen: "panel", tipo: "bloqueo", staff: st ? st.id : "", motivo: m, reminder: "off", emailReminder: "off" } },
  });
}

/** Le avisa al cliente por mail que se canceló el turno (y lo saca de su calendario). No falla nunca. */
export async function avisarCancelacion(cfg, event) {
  const t = turnoFromEvent(event);
  if (!t.email || !emailEnabled()) return false;
  try { await mailCancelacion(cfg, t); return true; }
  catch (e) { console.error("No se pudo mandar el mail de cancelación de", event.id, "-", e.message); return false; }
}

/** Cancela un turno de Cita a partir de su código de reserva. */
export async function cancel(cfg, { codigo }, ip) {
  requireCalendar();
  if (await limited("cancel:" + ip, 10, 60 * 60000)) throw new UserError("Demasiados intentos. Probá más tarde.", 429);
  const code = String(codigo || "").trim().toUpperCase();
  if (!/^(CB|AD)-[0-9A-F]{6}$/.test(code)) throw new UserError("El código de reserva tiene este formato: CB-1A2B3C.");
  const found = await findByCode(code);
  if (!found.length) throw new UserError("No encontré un turno próximo con ese código. Revisalo o pedí hablar con una persona.", 404);
  const { cal, event } = found[0];
  const p = event.extendedProperties.private;
  const startsAt = new Date(event.start.dateTime || event.start.date);
  const when = localParts(startsAt, TZ());
  if (cfg.cancelarHasta && startsAt.getTime() - Date.now() < cfg.cancelarHasta * 60000) {
    throw new UserError("Este turno ya no se puede cancelar online: hay que avisar con " + plazoTexto(cfg.cancelarHasta) + " de anticipación."
      + (cfg.whatsapp ? " Escribile al negocio por WhatsApp al " + cfg.whatsapp + "." : " Pedí hablar con una persona del negocio."), 409);
  }
  await deleteEvent(cal.id, event.id);
  await avisarCancelacion(cfg, event);
  return { ok: true, cancelado: (p.servicio || "Turno") + " del " + dayLabel(when.day) + " a las " + hm(when.minutes), cliente: p.cliente || "" };
}

/** Avisa al negocio que una persona tiene que responder. Queda como evento "disponible" (no ocupa horario). */
export async function handoff(cfg, { motivo, cliente, telefono }, ip) {
  if (await limited("handoff:" + ip, 5, 60 * 60000)) throw new UserError("Ya avisamos al equipo. Te responden a la brevedad.", 429);
  const m = String(motivo || "Consulta sin respuesta").trim().slice(0, 300);
  const c = String(cliente || "").trim().slice(0, 40);
  const phone = telefono ? normalizePhone(String(telefono).slice(0, 30)) : null;
  const contacto = cfg.whatsapp ? " Si es urgente, escribí por WhatsApp al " + cfg.whatsapp + "." : "";
  if (calendarEnabled()) {
    const start = new Date(), end = new Date(start.getTime() + 15 * 60000), tz = TZ();
    await insertEvent(calendarFor(null), {
      summary: "Consulta para responder" + (c ? " · " + c : ""),
      description: [m, "", "Cliente: " + (c || "(sin nombre)"), phone ? "Tel: +" + phone : "Tel: (no informado)", "", "Derivado por Cita (CitaBot)"].join("\n"),
      start: { dateTime: start.toISOString(), timeZone: tz }, end: { dateTime: end.toISOString(), timeZone: tz },
      transparency: "transparent",
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 0 }] },
      extendedProperties: { private: { vlf: "consulta", cliente: c, phone: phone || "", motivo: m, reminder: "off" } },
    });
  } else {
    console.log("Consulta derivada (sin Google Calendar):", m, c, phone || "");
  }
  return { ok: true, mensaje: "Avisado al equipo del negocio. Responden en horario de atención." + contacto };
}
