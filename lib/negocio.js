// Datos del negocio (nombre, horarios, equipo, servicios, seña) y plan contratado.
// Orden de lectura: variable NEGOCIO_JSON (Vercel) → data/negocio.json (Docker) → datos de ejemplo.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import EJEMPLO from "../config/negocio-ejemplo.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DATA_FILE = () => process.env.NEGOCIO_FILE || join(ROOT, "data", "negocio.json");

export const DIAS = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
export const DIAS_LABEL = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
export const TONOS = ["vos", "emojis", "usted"];
export const DURACIONES = [15, 30, 45, 60, 75, 90, 120, 150, 180, 210, 240, 300, 360, 420, 480];

// Lo que incluye cada plan. VLF Soluciones IT define el plan de cada cliente con CITABOT_PLAN.
export const PLANES = {
  esencial: { nombre: "Esencial", ia: false, recordatorios: false, maxStaff: 2 },
  profesional: { nombre: "Profesional", ia: true, recordatorios: true, maxStaff: 5 },
  premium: { nombre: "Premium", ia: true, recordatorios: true, maxStaff: 30 },
};
export function plan() {
  const id = String(process.env.CITABOT_PLAN || "profesional").trim().toLowerCase();
  const key = PLANES[id] ? id : "profesional";
  return { id: key, ...PLANES[key] };
}

const str = (v, max) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const int = (v, min, max, def) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def; };
export const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30);
export const parseHM = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || "").trim()); return m && +m[1] <= 24 && +m[2] < 60 && +m[1] * 60 + +m[2] <= 1440 ? +m[1] * 60 + +m[2] : null; };
export const money = (n) => new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 }).format(n || 0);

function cleanLogo(v) {
  if (typeof v !== "string") return "";
  if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= 300000) return v;
  if (/^\/assets\/[\w.-]+\.(png|jpe?g|webp|svg)$/i.test(v)) return v;
  return "";
}

function cleanHorarios(h) {
  const out = {};
  for (const d of DIAS) {
    const list = Array.isArray(h && h[d]) ? h[d] : [];
    const ranges = [];
    for (const r of list.slice(0, 3)) {
      const a = parseHM(r && r[0]), b = parseHM(r && r[1]);
      if (a != null && b != null && b > a) ranges.push([r[0].trim().padStart(5, "0"), r[1].trim().padStart(5, "0")]);
    }
    ranges.sort((x, y) => parseHM(x[0]) - parseHM(y[0]));
    out[d] = ranges.filter((r, i) => i === 0 || parseHM(r[0]) >= parseHM(ranges[i - 1][1]));
  }
  return out;
}

/** Valida y completa los datos del negocio. Lanza un error con un mensaje claro si algo no sirve. */
export function normalize(raw, { strict = false } = {}) {
  const src = raw && typeof raw === "object" ? raw : {};
  const p = plan();
  const fail = (msg) => { if (strict) { const e = new Error(msg); e.user = true; throw e; } };

  // Equipo: el id queda fijo porque es la etiqueta que se usa en Google Calendar.
  // Los profesionales nuevos llegan del panel con un id provisorio ("nuevo-xxxx"): se reemplaza por uno armado con el nombre.
  const staff = [], seenStaff = new Set(), remap = {};
  for (const s of Array.isArray(src.staff) ? src.staff.slice(0, 50) : []) {
    const nombre = str(s && s.nombre, 30);
    if (!nombre) continue;
    const given = String((s && s.id) || "");
    let id = slug(given && !given.startsWith("nuevo-") ? given : nombre) || "prof";
    while (seenStaff.has(id)) id = id.slice(0, 26) + "-" + Math.floor(Math.random() * 900 + 100);
    seenStaff.add(id);
    if (given) remap[given] = id;
    staff.push({ id, nombre, rol: str(s && s.rol, 60) });
  }
  if (!staff.length) { fail("Cargá al menos una persona en el equipo."); staff.push(...EJEMPLO.staff); }
  if (staff.length > p.maxStaff) { fail(`El plan ${p.nombre} permite hasta ${p.maxStaff} profesionales.`); staff.length = p.maxStaff; }
  const staffIds = staff.map((s) => s.id);

  const servicios = [], seenSvc = new Set();
  for (const s of Array.isArray(src.servicios) ? src.servicios.slice(0, 60) : []) {
    const nombre = str(s && s.nombre, 60);
    if (!nombre) continue;
    let id = slug((s && s.id) || nombre) || "servicio";
    while (seenSvc.has(id)) id = id.slice(0, 26) + "-" + Math.floor(Math.random() * 900 + 100);
    seenSvc.add(id);
    const who = Array.isArray(s.staff) ? s.staff.map((x) => remap[String(x)] || String(x)).filter((x) => staffIds.includes(x)) : [];
    servicios.push({
      id, nombre,
      dur: DURACIONES.includes(Number(s.dur)) ? Number(s.dur) : 60,
      precio: int(s.precio, 0, 100000000, 0),
      staff: who.length ? [...new Set(who)] : staffIds.slice(),
      desc: str(s.desc, 200),
    });
  }
  if (!servicios.length) { fail("Cargá al menos un servicio."); servicios.push(...EJEMPLO.servicios.map((x) => ({ ...x, staff: staffIds.slice() }))); }

  const horarios = cleanHorarios(src.horarios);
  if (!DIAS.some((d) => horarios[d].length)) { fail("Cargá el horario de atención de al menos un día."); Object.assign(horarios, cleanHorarios(EJEMPLO.horarios)); }

  const nombre = str(src.nombre, 60);
  if (!nombre) fail("Falta el nombre del negocio.");

  const s = src.sena && typeof src.sena === "object" ? src.sena : {};
  return {
    nombre: nombre || EJEMPLO.nombre,
    descripcion: str(src.descripcion, 200),
    direccion: str(src.direccion, 160),
    instagram: str(src.instagram, 40).replace(/^@/, "").replace(/[^\w.]/g, ""),
    whatsapp: str(src.whatsapp, 30),
    pagos: str(src.pagos, 160),
    cancelacion: str(src.cancelacion, 300),
    noOfrece: str(src.noOfrece, 200),
    tono: TONOS.includes(src.tono) ? src.tono : "vos",
    color: /^#[0-9a-f]{6}$/i.test(src.color || "") ? src.color.toLowerCase() : "#7c4ddb",
    logo: cleanLogo(src.logo),
    intervalo: [15, 30, 60].includes(Number(src.intervalo)) ? Number(src.intervalo) : 30,
    diasAgenda: int(src.diasAgenda, 3, 60, 14),
    anticipacion: int(src.anticipacion, 0, 2880, 60),
    cancelarHasta: int(src.cancelarHasta, 0, 10080, 0), // minutos antes del turno; 0 = se puede cancelar siempre
    horarios, staff, servicios,
    sena: {
      on: Boolean(s.on),
      pct: int(s.pct, 1, 100, 30),
      desde: int(s.desde, 0, 100000000, 0),
      pago: str(s.pago, 160) || "transferencia",
      plazo: str(s.plazo, 100) || "dentro de las 2 horas de reservar",
      devol: str(s.devol, 300),
    },
  };
}

let cache = null;
/** Datos actuales del negocio, ya validados. */
export function loadConfig() {
  const env = process.env.NEGOCIO_JSON;
  if (env) {
    if (cache && cache.raw === env) return cache.cfg;
    try { const cfg = normalize(JSON.parse(env)); cache = { raw: env, cfg }; return cfg; }
    catch (e) { console.error("NEGOCIO_JSON no es un JSON válido:", e.message); }
  }
  try { return normalize(JSON.parse(readFileSync(DATA_FILE(), "utf8"))); }
  catch (e) { if (e.code !== "ENOENT") console.error("No se pudo leer data/negocio.json:", e.message); }
  return normalize(EJEMPLO);
}

/** ¿Se están usando los datos de ejemplo? (todavía no se cargó el negocio real) */
export function isExample() {
  if (process.env.NEGOCIO_JSON) return false;
  try { readFileSync(DATA_FILE()); return false; } catch { return true; }
}

/** Guarda los datos del negocio. En Vercel no se puede escribir: lanza un error con code READONLY. */
export function saveConfig(raw) {
  const cfg = normalize(raw, { strict: true });
  if (process.env.NEGOCIO_JSON || process.env.VERCEL) {
    const e = new Error("En esta instalación los datos se guardan en la variable NEGOCIO_JSON");
    e.code = "READONLY"; e.cfg = cfg; throw e;
  }
  const file = DATA_FILE();
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".tmp", JSON.stringify(cfg, null, 2), "utf8");
  renameSync(file + ".tmp", file);
  return cfg;
}

// ---------- Ayudas para la agenda ----------
const dowOf = (day) => { const [y, m, d] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
/** Franjas de atención de un día, en minutos: [[540, 780], [960, 1200]] */
export const rangesFor = (cfg, day) => (cfg.horarios[DIAS[dowOf(day)]] || []).map(([a, b]) => [parseHM(a), parseHM(b)]);

export function findService(cfg, v) {
  const t = String(v || "").trim().toLowerCase();
  return cfg.servicios.find((s) => s.id === t) || cfg.servicios.find((s) => s.nombre.toLowerCase() === t)
    || cfg.servicios.find((s) => slug(s.nombre) === slug(t)) || null;
}
export function findStaff(cfg, v) {
  const t = String(v || "").trim().toLowerCase();
  return t ? cfg.staff.find((p) => p.id === t || p.nombre.toLowerCase() === t) || null : null;
}
/** Etiqueta de un evento del calendario → id del profesional. null = no se sabe (ocupa a todo el equipo). */
export function staffIdForTag(cfg, tag) {
  const p = findStaff(cfg, tag);
  return p ? p.id : null;
}
export const senaFor = (cfg, svc) => (cfg.sena.on && svc.precio >= cfg.sena.desde ? Math.round((svc.precio * cfg.sena.pct) / 100) : 0);

export function senaPolicy(cfg) {
  if (!cfg.sena.on) return "No se pide seña: el turno se confirma con el nombre y el celular, y se paga el día de la atención.";
  return "Para confirmar los servicios desde " + money(cfg.sena.desde) + " se pide una seña del " + cfg.sena.pct + "% del precio. "
    + "Se paga por " + cfg.sena.pago + ", " + cfg.sena.plazo + ". La seña se descuenta del total el día del turno. " + cfg.sena.devol;
}

/** "martes y miércoles de 09:00 a 13:00 y de 16:00 a 20:00; sábado de 09:00 a 14:00. Cerrado: domingo y lunes." */
export function horariosTexto(cfg) {
  const groups = [], closed = [];
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    const r = cfg.horarios[DIAS[i]];
    if (!r.length) { closed.push(DIAS_LABEL[i]); continue; }
    const key = r.map(([a, b]) => "de " + a + " a " + b).join(" y ");
    const last = groups[groups.length - 1];
    if (last && last.key === key && last.days[last.days.length - 1] === (i === 0 ? 6 : i - 1)) last.days.push(i);
    else groups.push({ key, days: [i] });
  }
  const join = (arr) => (arr.length < 2 ? arr.join("") : arr.slice(0, -1).join(", ") + " y " + arr[arr.length - 1]);
  const txt = groups.map((g) => (g.days.length > 2 ? DIAS_LABEL[g.days[0]] + " a " + DIAS_LABEL[g.days[g.days.length - 1]] : join(g.days.map((d) => DIAS_LABEL[d]))) + " " + g.key).join("; ");
  return txt + (closed.length ? ". Cerrado: " + join(closed) + "." : ".");
}
