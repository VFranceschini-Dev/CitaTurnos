// Motor de calendario de AulaPlan.
// Todas las fechas son textos "AAAA-MM-DD" y se calculan en UTC para no depender del huso horario.
// Es código puro (sin disco ni red), así se prueba fácil y se puede reutilizar en el navegador.

const DAY = 86400000;
export const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

export const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && toDate(s).toISOString().slice(0, 10) === s;
export const isTime = (s) => typeof s === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const toDate = (s) => new Date(s + "T00:00:00Z");
export const fmt = (d) => d.toISOString().slice(0, 10);
export const addDays = (s, n) => fmt(new Date(toDate(s).getTime() + n * DAY));
export const weekday = (s) => toDate(s).getUTCDay();
export const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Lunes de la semana de la fecha dada. */
export function mondayOf(s) {
  const w = weekday(s);
  return addDays(s, w === 0 ? -6 : 1 - w);
}

/** Fecha de hoy en el huso horario de la escuela (por defecto, Argentina). */
export function today(tz = process.env.TZ || "America/Argentina/Buenos_Aires", now = new Date()) {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const g = (t) => p.find((x) => x.type === t).value;
  return `${g("year")}-${g("month")}-${g("day")}`;
}

/**
 * Días sin clase para un curso: feriados de la escuela + suspensiones de la escuela o del curso.
 * Devuelve un Map fecha -> motivo.
 */
export function diasSinClase(escuela, suspensiones = [], cursoId = null) {
  const m = new Map();
  for (const f of escuela?.calendario?.feriados || []) m.set(f.fecha, f.motivo || "Feriado");
  for (const s of suspensiones) if (!s.cursoId || s.cursoId === cursoId) m.set(s.fecha, s.motivo || "Sin clases");
  return m;
}

/**
 * Encuentros (sesiones de clase) de un curso entre dos fechas, según su horario semanal.
 * Un encuentro = un bloque del horario en una fecha concreta.
 */
export function encuentros(curso, desde, hasta, sinClase = new Map()) {
  const out = [];
  const bloques = [...(curso.horario || [])].sort((a, b) => a.dia - b.dia || minutes(a.inicio) - minutes(b.inicio));
  if (!bloques.length || !isDate(desde) || !isDate(hasta) || desde > hasta) return out;
  // Tope de seguridad: dos años de calendario.
  const fin = hasta < addDays(desde, 730) ? hasta : addDays(desde, 730);
  for (let d = desde; d <= fin; d = addDays(d, 1)) {
    const w = weekday(d);
    for (const b of bloques) {
      if (b.dia !== w) continue;
      out.push({ fecha: d, inicio: b.inicio, fin: b.fin, cursoId: curso.id, suspendido: sinClase.get(d) || null });
    }
  }
  return out;
}

/**
 * Proyección del plan de un curso: a qué encuentro le toca cada clase planificada.
 *
 * Reglas:
 * - Las clases "dictada" quedan en la fecha en que se dictaron.
 * - Las pendientes se ubican en orden (unidad y luego clase) en los encuentros libres desde `hoy`.
 *   Si se suspende un día, todo lo que sigue se corre solo: esto es la replanificación automática.
 * - Una clase puede ocupar varios encuentros seguidos (campo `encuentros`, por defecto 1).
 *
 * Devuelve { asignaciones, sinUbicar, libres, resumen }.
 */
export function proyectar({ curso, escuela, unidades = [], clases = [], suspensiones = [], hoy }) {
  const cal = escuela?.calendario || {};
  const inicio = isDate(cal.inicio) ? cal.inicio : hoy;
  const fin = isDate(cal.fin) ? cal.fin : addDays(hoy, 180);
  const sinClase = diasSinClase(escuela, suspensiones, curso.id);
  const todos = encuentros(curso, inicio, fin, sinClase);
  const habiles = todos.filter((e) => !e.suspendido);

  const ordenUnidad = new Map(unidades.map((u) => [u.id, u.orden ?? 0]));
  const ordenadas = clases
    .filter((c) => c.cursoId === curso.id)
    .sort((a, b) => (ordenUnidad.get(a.unidadId) ?? 1e9) - (ordenUnidad.get(b.unidadId) ?? 1e9) || (a.orden ?? 0) - (b.orden ?? 0));

  const asignaciones = []; // { claseId, fecha, inicio, fin, estado, parte, partes }
  const ocupados = new Set();
  for (const c of ordenadas) {
    if (c.estado === "dictada" && isDate(c.fechaDictada)) {
      const e = habiles.find((x) => x.fecha === c.fechaDictada && !ocupados.has(key(x))) || { fecha: c.fechaDictada, inicio: null, fin: null };
      if (e.inicio) ocupados.add(key(e));
      asignaciones.push({ claseId: c.id, fecha: e.fecha, inicio: e.inicio, fin: e.fin, estado: "dictada", parte: 1, partes: 1 });
    }
  }

  const futuros = habiles.filter((e) => e.fecha >= hoy && !ocupados.has(key(e)));
  let i = 0;
  const sinUbicar = [];
  for (const c of ordenadas) {
    if (c.estado === "dictada") continue;
    const partes = Math.max(1, Math.min(10, Number(c.encuentros) || 1));
    if (i + partes > futuros.length) { sinUbicar.push(c.id); i = futuros.length; continue; }
    for (let p = 1; p <= partes; p++) {
      const e = futuros[i++];
      asignaciones.push({ claseId: c.id, fecha: e.fecha, inicio: e.inicio, fin: e.fin, estado: "pendiente", parte: p, partes });
    }
  }
  const libres = futuros.slice(i);

  const dictadas = ordenadas.filter((c) => c.estado === "dictada").length;
  const pendientes = ordenadas.length - dictadas;
  const necesarios = ordenadas.filter((c) => c.estado !== "dictada").reduce((n, c) => n + Math.max(1, Math.min(10, Number(c.encuentros) || 1)), 0);
  const restantes = habiles.filter((e) => e.fecha >= hoy).length - (habiles.filter((e) => e.fecha >= hoy && ocupados.has(key(e))).length);

  // Fecha estimada de cierre de cada unidad (último encuentro de sus clases).
  const cierreUnidad = {};
  for (const a of asignaciones) {
    const c = ordenadas.find((x) => x.id === a.claseId);
    if (c?.unidadId && (!cierreUnidad[c.unidadId] || a.fecha > cierreUnidad[c.unidadId])) cierreUnidad[c.unidadId] = a.fecha;
  }

  return {
    asignaciones,
    sinUbicar,
    libres: libres.map((e) => ({ fecha: e.fecha, inicio: e.inicio, fin: e.fin })),
    suspendidos: todos.filter((e) => e.suspendido).map((e) => ({ fecha: e.fecha, inicio: e.inicio, motivo: e.suspendido })),
    resumen: {
      total: ordenadas.length,
      dictadas,
      pendientes,
      avance: ordenadas.length ? Math.round((dictadas / ordenadas.length) * 100) : 0,
      encuentrosRestantes: restantes,
      encuentrosNecesarios: necesarios,
      // Positivo: encuentros de sobra. Negativo: faltan encuentros para terminar el programa.
      margen: restantes - necesarios,
      cierreEstimado: asignaciones.filter((a) => a.estado === "pendiente").map((a) => a.fecha).sort().pop() || null,
      finCiclo: fin,
      cierreUnidad,
    },
  };
}

const key = (e) => e.fecha + " " + e.inicio;

/** Calendario .ics (para Google Calendar, Outlook, etc.) con las clases proyectadas de un curso. */
export function ics(curso, proyeccion, clasesPorId, tzid = process.env.TZ || "America/Argentina/Buenos_Aires") {
  const esc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const dt = (fecha, hora) => fecha.replace(/-/g, "") + "T" + hora.replace(":", "") + "00";
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//VLF Soluciones IT//AulaPlan//ES", "CALSCALE:GREGORIAN", "X-WR-CALNAME:" + esc(curso.nombre)];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  for (const a of proyeccion.asignaciones) {
    if (!a.inicio) continue;
    const c = clasesPorId.get(a.claseId);
    if (!c) continue;
    const titulo = c.titulo + (a.partes > 1 ? ` (${a.parte}/${a.partes})` : "");
    lines.push(
      "BEGIN:VEVENT",
      `UID:${c.id}-${a.parte}@aulaplan`,
      "DTSTAMP:" + stamp,
      `DTSTART;TZID=${tzid}:${dt(a.fecha, a.inicio)}`,
      `DTEND;TZID=${tzid}:${dt(a.fecha, a.fin)}`,
      "SUMMARY:" + esc(`${curso.nombre}: ${titulo}`),
      "DESCRIPTION:" + esc([c.objetivos && "Objetivos: " + c.objetivos, c.recursos && "Recursos: " + c.recursos].filter(Boolean).join("\n")),
      "END:VEVENT",
    );
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n") + "\r\n";
}
