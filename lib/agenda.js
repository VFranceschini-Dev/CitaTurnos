// Dónde se guardan los turnos. Todo el código usa este módulo, nunca uno de los de abajo directo.
// - Si están GOOGLE_CALENDAR_ID y la cuenta de servicio: Google Calendar del negocio.
// - Si no: la agenda propia de CitaBot (archivo en Docker/computadora, Redis en Vercel).
import * as google from "./google-calendar.js";
import * as propia from "./agenda-propia.js";
import { zonedToDate, nextDay, TZ } from "./tz.js";

export { isCitaEvent, staffTagOf, eventToBlocks } from "./google-calendar.js";
import { eventToBlocks } from "./google-calendar.js";

const usesGoogle = () => Boolean(process.env.GOOGLE_CALENDAR_ID) && google.calendarEnabled();
const impl = () => (usesGoogle() ? google : propia);

/** "google", "redis", "archivo" o null (no hay dónde guardar turnos). */
export function agendaKind() {
  if (usesGoogle()) return "google";
  return propia.backend();
}
/** ¿Se pueden consultar y reservar turnos? (el nombre quedó de cuando solo existía Google Calendar) */
export const calendarEnabled = () => agendaKind() != null;

export const staffCalendars = () => (usesGoogle() ? google.staffCalendars() : {});
export const calendarFor = (staffId) => (usesGoogle() ? google.calendarFor(staffId) : "propia");
export const allCalendars = () => (usesGoogle() ? google.allCalendars() : [{ id: "propia", staff: null }]);

export const listEvents = (...a) => impl().listEvents(...a);
export const insertEvent = (...a) => impl().insertEvent(...a);
export const getEvent = (...a) => impl().getEvent(...a);
export const patchEvent = (...a) => impl().patchEvent(...a);
export const deleteEvent = (...a) => impl().deleteEvent(...a);
export const findByCode = (...a) => impl().findByCode(...a);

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
