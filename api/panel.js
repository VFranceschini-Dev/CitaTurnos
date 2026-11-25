// Panel privado del dueño del negocio.
// GET  /api/panel                         -> estado: { enabled, loggedIn, calendar, whatsapp }
// GET  /api/panel?from=YYYY-MM-DD&to=...  -> turnos con todos los datos (requiere sesión)
// POST /api/panel { action: "login", password } | { action: "logout" } | { action: "cancel", eventId, staff }
import { calendarEnabled, agendaKind, allCalendars, listEvents, calendarFor, getEvent, deleteEvent, staffTagOf, isCitaEvent } from "../lib/agenda.js";
import { whatsappEnabled, normalizePhone } from "../lib/whatsapp.js";
import { phoneOf, clientOf } from "../lib/reminders.js";
import { panelEnabled, checkPassword, sessionCookie, clearCookie, hasSession } from "../lib/panel-auth.js";
import { clientIp, limited, readBody, str } from "../lib/http.js";
import { isDay, localParts, zonedToDate, nextDay, TZ } from "../lib/tz.js";
import { plan, loadConfig } from "../lib/negocio.js";
import { avisarCancelacion, book, blockTime } from "../lib/turnos.js";
import { emailOf, emailRemindersOn } from "../lib/mail-turnos.js";

function reminderState(p, phone, waOn) {
  if (!waOn) return "desactivado";
  if (p.reminder === "sent") return "enviado";
  if (p.reminder === "failed") return "fallo";
  if (p.reminder === "off") return "desactivado";
  return phone ? "pendiente" : "sin-celular";
}

function toRow(e, cal, tz, waOn, mailOn) {
  if (!e || e.status === "cancelled") return null;
  const p = (e.extendedProperties && e.extendedProperties.private) || {};
  let start, end, allDay = false;
  if (e.start && e.start.dateTime) { start = new Date(e.start.dateTime); end = new Date(e.end.dateTime); }
  else if (e.start && e.start.date) { allDay = true; start = zonedToDate(e.start.date, 0, tz); end = zonedToDate(e.end.date, 0, tz); }
  else return null;
  const a = localParts(start, tz), b = localParts(end, tz);
  const rawPhone = phoneOf(e);
  const phone = rawPhone ? normalizePhone(rawPhone) : null;
  return {
    id: e.id,
    staff: staffTagOf(e, cal.staff),
    calendarStaff: cal.staff,
    day: a.day,
    start: allDay ? 0 : a.minutes,
    end: allDay || b.day !== a.day ? 1440 : b.minutes,
    allDay,
    title: String(e.summary || "(sin título)").slice(0, 120),
    cliente: clientOf(e) || "",
    telefono: phone || (rawPhone ? String(rawPhone).slice(0, 30) : ""),
    servicio: p.servicio || "",
    code: p.code || "",
    precio: p.precio !== undefined && p.precio !== "" && Number.isFinite(Number(p.precio)) ? Number(p.precio) : null,
    sena: Number(p.sena) || 0,
    origen: p.vlf === "consulta" ? "consulta" : p.origen === "panel" ? (p.tipo === "bloqueo" ? "bloqueo" : "manual") : isCitaEvent(e) ? "cita" : "manual",
    motivo: p.vlf === "consulta" ? String(p.motivo || "").slice(0, 300) : "",
    libre: e.transparency === "transparent",
    reminder: reminderState(p, phone, waOn),
    reminderAt: p.reminderAt || "",
    reminderError: p.reminderError || "",
    email: emailOf(e) || "",
    emailReminder: !mailOn ? "desactivado" : p.emailReminder === "sent" ? "enviado" : p.emailReminder === "failed" ? "fallo" : p.emailReminder === "off" ? "desactivado" : emailOf(e) ? "pendiente" : "sin-mail",
    link: typeof e.htmlLink === "string" && e.htmlLink.startsWith("https://") ? e.htmlLink : "",
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Robots-Tag", "noindex");
  const ip = clientIp(req);

  if (req.method === "GET") {
    const url = new URL(req.url || "/", "http://localhost");
    const from = (req.query && req.query.from) || url.searchParams.get("from");
    const to = (req.query && req.query.to) || url.searchParams.get("to");
    const loggedIn = hasSession(req);
    if (!from) {
      return res.status(200).json({ enabled: panelEnabled(), loggedIn, calendar: calendarEnabled(), whatsapp: whatsappEnabled() && plan().recordatorios, email: emailRemindersOn(), agenda: agendaKind(), timezone: TZ(),
        today: localParts(new Date()).day, plan: plan() });
    }
    if (!loggedIn) return res.status(401).json({ error: "Iniciá sesión para ver el panel" });
    if (!calendarEnabled()) return res.status(404).json({ error: "La agenda no está configurada" });
    if (!isDay(from) || !isDay(to) || to < from || (Date.parse(to) - Date.parse(from)) / 86400000 > 31) return res.status(400).json({ error: "Fechas inválidas" });
    try {
      const tz = TZ(), waOn = whatsappEnabled() && plan().recordatorios, mailOn = emailRemindersOn();
      const rows = [];
      for (const cal of allCalendars()) {
        const events = await listEvents(cal.id, zonedToDate(from, 0, tz), zonedToDate(nextDay(to), 0, tz));
        for (const e of events) { const r = toRow(e, cal, tz, waOn, mailOn); if (r && r.day >= from && r.day <= to) rows.push(r); }
      }
      rows.sort((x, y) => (x.day + String(x.start).padStart(4, "0")).localeCompare(y.day + String(y.start).padStart(4, "0")));
      return res.status(200).json({ rows });
    } catch (e) {
      console.error("Panel:", e.message);
      return res.status(502).json({ error: agendaKind() === "google" ? "No se pudo leer Google Calendar" : "No se pudo leer la agenda" });
    }
  }

  if (req.method !== "POST") { res.setHeader("Allow", "GET, POST"); return res.status(405).json({ error: "Método no permitido" }); }
  if (!panelEnabled()) return res.status(404).json({ error: "El panel no está activado" });
  const body = readBody(req);
  if (!body) return res.status(400).json({ error: "Pedido inválido" });

  if (body.action === "login") {
    if (await limited("panel-login:" + ip, 8, 15 * 60000)) return res.status(429).json({ error: "Demasiados intentos. Esperá 15 minutos." });
    if (!checkPassword(body.password)) return res.status(401).json({ error: "Contraseña incorrecta" });
    res.setHeader("Set-Cookie", sessionCookie(req));
    return res.status(200).json({ ok: true });
  }
  if (body.action === "logout") {
    res.setHeader("Set-Cookie", clearCookie(req));
    return res.status(200).json({ ok: true });
  }
  if (!hasSession(req)) return res.status(401).json({ error: "La sesión venció. Volvé a ingresar." });

  if (body.action === "cancel") {
    const eventId = str(body.eventId, 200);
    const staff = str(body.staff, 30); // clave de GOOGLE_STAFF_CALENDARS; vacío = calendario principal
    if (!eventId) return res.status(400).json({ error: "Falta el turno" });
    try {
      const cal = calendarFor(staff);
      const ev = await getEvent(cal, eventId);
      // En Google Calendar, lo que el dueño cargó allá se borra allá. En la agenda propia se puede borrar todo desde el panel.
      if (agendaKind() === "google" && !isCitaEvent(ev)) return res.status(403).json({ error: "Este turno se cargó a mano: cancelalo desde Google Calendar" });
      await deleteEvent(cal, eventId);
      const mailed = await avisarCancelacion(loadConfig(), ev);
      return res.status(200).json({ ok: true, mailed });
    } catch (e) {
      if (e.status === 404 || e.status === 410) return res.status(200).json({ ok: true, alreadyGone: true });
      console.error("Panel cancelar:", e.message);
      return res.status(502).json({ error: "No se pudo cancelar el turno" });
    }
  }

  if (body.action === "add" || body.action === "block") {
    if (!calendarEnabled()) return res.status(404).json({ error: "La agenda no está configurada" });
    try {
      const cfg = loadConfig();
      if (body.action === "block") { await blockTime(cfg, body); return res.status(200).json({ ok: true }); }
      const r = await book(cfg, { servicio: body.servicio, fecha: body.fecha, hora: body.hora, profesional: body.profesional, nombre: body.nombre, telefono: body.telefono, email: body.email }, ip, { manual: true });
      return res.status(200).json(r);
    } catch (e) {
      if (e.user) return res.status(e.status || 400).json({ error: e.message });
      console.error("Panel agregar:", e.message);
      return res.status(502).json({ error: "No se pudo guardar en la agenda" });
    }
  }
  return res.status(400).json({ error: "Acción desconocida" });
}
