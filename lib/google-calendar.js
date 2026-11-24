// Conexión con Google Calendar usando una cuenta de servicio (sin dependencias externas).
// La peluquería comparte su calendario con el mail de la cuenta de servicio,
// con permiso "Hacer cambios en los eventos".
import { createSign } from "node:crypto";
import { readFileSync } from "node:fs";
import { localParts, zonedToDate, nextDay, TZ } from "./tz.js";

let account = null;
let cachedToken = null;

function serviceAccount() {
  if (account) return account;
  let raw = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw && process.env.GOOGLE_SERVICE_ACCOUNT_FILE) raw = readFileSync(process.env.GOOGLE_SERVICE_ACCOUNT_FILE, "utf8");
  if (!raw) return null;
  const j = JSON.parse(raw);
  if (!j.client_email || !j.private_key) throw new Error("El archivo de la cuenta de servicio no tiene client_email o private_key");
  account = { email: j.client_email, key: j.private_key, tokenUri: j.token_uri || "https://oauth2.googleapis.com/token" };
  return account;
}

export function calendarEnabled() {
  if (!process.env.GOOGLE_CALENDAR_ID) return false;
  try { return Boolean(serviceAccount()); } catch (e) { console.error("Google Calendar:", e.message); return false; }
}

/** Calendarios separados por profesional (opcional): {"caro":"id@group.calendar.google.com"} */
export function staffCalendars() {
  try { const m = JSON.parse(process.env.GOOGLE_STAFF_CALENDARS || "{}"); return m && typeof m === "object" ? m : {}; }
  catch { return {}; }
}
export function calendarFor(staffId) {
  const m = staffCalendars();
  return (staffId && m[staffId]) || process.env.GOOGLE_CALENDAR_ID;
}
export function allCalendars() {
  const main = process.env.GOOGLE_CALENDAR_ID;
  const list = [{ id: main, staff: null }];
  for (const [staff, id] of Object.entries(staffCalendars())) if (id && id !== main) list.push({ id, staff });
  return list;
}

const b64url = (s) => Buffer.from(s).toString("base64url");

async function accessToken() {
  if (cachedToken && cachedToken.exp > Date.now() + 60000) return cachedToken.token;
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64url(JSON.stringify({ iss: sa.email, scope: "https://www.googleapis.com/auth/calendar", aud: sa.tokenUri, iat: now, exp: now + 3600 }));
  const sig = createSign("RSA-SHA256").update(head + "." + claim).sign(sa.key, "base64url");
  const r = await fetch(sa.tokenUri, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: head + "." + claim + "." + sig }),
    signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d || !d.access_token) throw new Error("Google no aceptó la cuenta de servicio: " + ((d && (d.error_description || d.error)) || r.status));
  cachedToken = { token: d.access_token, exp: Date.now() + (Number(d.expires_in) || 3600) * 1000 };
  return cachedToken.token;
}

async function api(method, path, { query, body } = {}) {
  const token = await accessToken();
  const url = new URL((process.env.GOOGLE_CALENDAR_API || "https://www.googleapis.com/calendar/v3") + path);
  if (query) for (const [k, v] of Object.entries(query)) if (v != null) url.searchParams.set(k, String(v));
  const r = await fetch(url, {
    method,
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20000),
  });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error("Google Calendar " + r.status + ": " + ((data && data.error && data.error.message) || "error"));
    e.status = r.status;
    throw e;
  }
  return data;
}

const eventsPath = (cal) => "/calendars/" + encodeURIComponent(cal) + "/events";

export async function listEvents(cal, timeMin, timeMax, extra = {}) {
  const out = [];
  let pageToken;
  do {
    const d = await api("GET", eventsPath(cal), {
      query: { timeMin: timeMin.toISOString(), timeMax: timeMax ? timeMax.toISOString() : null, singleEvents: true, orderBy: "startTime", maxResults: 250, pageToken, ...extra },
    });
    out.push(...((d && d.items) || []));
    pageToken = d && d.nextPageToken;
  } while (pageToken && out.length < 2500);
  return out;
}
export const insertEvent = (cal, body) => api("POST", eventsPath(cal), { body });
export const getEvent = (cal, id) => api("GET", eventsPath(cal) + "/" + encodeURIComponent(id));
export const patchEvent = (cal, id, body) => api("PATCH", eventsPath(cal) + "/" + encodeURIComponent(id), { body });
export const deleteEvent = (cal, id) => api("DELETE", eventsPath(cal) + "/" + encodeURIComponent(id));

/** Busca, en todos los calendarios, los turnos futuros de Cita con ese código de reserva. */
export async function findByCode(code) {
  const out = [];
  for (const cal of allCalendars()) {
    const events = await listEvents(cal.id, new Date(), null, { privateExtendedProperty: "code=" + code });
    for (const e of events) if (e.status !== "cancelled" && isCitaEvent(e)) out.push({ cal, event: e });
  }
  return out;
}

/**
 * ¿Lo reservó Cita? Los turnos nuevos se marcan con vlf="1".
 * Se sigue aceptando la marca vieja adige="1" para no perder los turnos ya guardados.
 */
export function isCitaEvent(event) {
  const p = (event && event.extendedProperties && event.extendedProperties.private) || {};
  return p.vlf === "1" || p.adige === "1";
}

/**
 * A quién bloquea un evento: el calendario del profesional, la propiedad guardada
 * por el asistente, o una etiqueta entre corchetes en el título ("Corte Juan [Caro]").
 * Sin etiqueta devuelve null, que la página interpreta como "ocupa a todo el equipo".
 */
export function staffTagOf(event, calendarStaff) {
  if (calendarStaff) return calendarStaff;
  const p = (event.extendedProperties && event.extendedProperties.private) || {};
  if (p.staff) return String(p.staff);
  const m = /\[([^\]]{1,30})\]/.exec(event.summary || "");
  return m ? m[1].trim() : null;
}

/** Convierte un evento en bloques ocupados por día, sin datos personales. */
export function eventToBlocks(event, calendarStaff, tz = TZ()) {
  if (!event || event.status === "cancelled" || event.transparency === "transparent") return [];
  let start, end;
  if (event.start && event.start.dateTime) { start = new Date(event.start.dateTime); end = new Date(event.end.dateTime); }
  else if (event.start && event.start.date) { start = zonedToDate(event.start.date, 0, tz); end = zonedToDate(event.end.date, 0, tz); }
  else return [];
  const staff = staffTagOf(event, calendarStaff);
  const cita = isCitaEvent(event);
  const blocks = [];
  let cur = start;
  for (let i = 0; cur < end && i < 31; i++) {
    const a = localParts(cur, tz);
    const dayEnd = zonedToDate(nextDay(a.day), 0, tz);
    const segEnd = end < dayEnd ? end : dayEnd;
    const endMin = segEnd.getTime() === dayEnd.getTime() ? 1440 : localParts(segEnd, tz).minutes;
    blocks.push({ day: a.day, start: a.minutes, dur: Math.max(1, endMin - a.minutes), staff, cita, id: cita ? event.id : undefined, created: cita ? event.created : undefined });
    cur = segEnd;
  }
  return blocks;
}

/** Todos los bloques ocupados entre dos días (inclusive), de todos los calendarios. */
export async function busyBlocks(fromDay, toDay, tz = TZ()) {
  const timeMin = zonedToDate(fromDay, 0, tz);
  const timeMax = zonedToDate(nextDay(toDay), 0, tz);
  const out = [];
  for (const cal of allCalendars()) {
    const events = await listEvents(cal.id, timeMin, timeMax);
    for (const e of events) for (const b of eventToBlocks(e, cal.staff, tz)) if (b.day >= fromDay && b.day <= toDay) out.push(b);
  }
  return out;
}
