// Agenda propia de CitaBot (sin Google Calendar).
// - En Docker o en tu computadora: archivo data/turnos.json (o TURNOS_FILE).
// - En Vercel: Upstash Redis / Vercel KV (no se puede escribir en disco).
// Los turnos se guardan con la misma forma que un evento de Google Calendar
// (summary, description, start/end, extendedProperties.private...), así el resto del código no cambia.
import { readFileSync, writeFileSync, mkdirSync, renameSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { redis, redisEnabled } from "./redis.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const FILE = () => process.env.TURNOS_FILE || join(ROOT, "data", "turnos.json");
const KEEP_MS = 400 * 86400000; // se guardan los turnos de hasta ~13 meses atrás (para el Excel)

/** "redis", "archivo" o null si no hay dónde guardar (Vercel sin Redis). */
export function backend() {
  if (redisEnabled()) return "redis";
  if (!process.env.VERCEL) return "archivo";
  return null;
}

const notFound = () => { const e = new Error("El turno no existe"); e.status = 404; return e; };
const t = (ev, k) => Date.parse((ev[k] && (ev[k].dateTime || ev[k].date)) || "");
const newId = () => randomBytes(10).toString("hex");
const merge = (ev, body) => {
  const out = { ...ev, ...body, updated: new Date().toISOString() };
  if (body.extendedProperties) out.extendedProperties = { private: { ...((ev.extendedProperties || {}).private), ...((body.extendedProperties || {}).private) } };
  return out;
};

// ---------- Archivo ----------
let queue = Promise.resolve();
/** Las escrituras van de a una, para que dos reservas al mismo tiempo no se pisen. */
const locked = (fn) => { const run = queue.then(fn, fn); queue = run.catch(() => {}); return run; };
function readAll() {
  try { const d = JSON.parse(readFileSync(FILE(), "utf8")); return Array.isArray(d.events) ? d.events : []; }
  catch (e) { if (e.code === "ENOENT") return []; throw new Error("No se pudo leer " + FILE() + ": " + e.message); }
}
function writeAll(events) {
  const limit = Date.now() - KEEP_MS;
  const keep = events.filter((e) => !(t(e, "end") < limit));
  mkdirSync(dirname(FILE()), { recursive: true });
  writeFileSync(FILE() + ".tmp", JSON.stringify({ events: keep }, null, 1), "utf8");
  renameSync(FILE() + ".tmp", FILE());
}

// ---------- Redis ----------
const K = { ev: (id) => "citabot:ev:" + id, all: "citabot:evs", code: (c) => "citabot:code:" + c };
const ttl = (ev) => String(Math.max(86400000, t(ev, "end") + KEEP_MS - Date.now()));

async function rGet(id) {
  const [raw] = await redis([["GET", K.ev(id)]]);
  if (!raw) throw notFound();
  return JSON.parse(raw);
}
async function rSave(ev, isNew) {
  const code = ev.extendedProperties && ev.extendedProperties.private && ev.extendedProperties.private.code;
  const cmds = [["SET", K.ev(ev.id), JSON.stringify(ev), "PX", ttl(ev)], ["ZADD", K.all, String(t(ev, "start")), ev.id]];
  if (code) cmds.push(["SET", K.code(code), ev.id, "PX", ttl(ev)]);
  if (isNew) cmds.push(["ZREMRANGEBYSCORE", K.all, "-inf", String(Date.now() - KEEP_MS)]);
  await redis(cmds);
}

// ---------- API (igual que google-calendar.js) ----------
export async function listEvents(_cal, timeMin, timeMax) {
  const min = timeMin.getTime(), max = timeMax ? timeMax.getTime() : Infinity;
  let events;
  if (backend() === "redis") {
    // Un turno puede haber empezado antes de timeMin y seguir: se mira un día para atrás.
    const [ids] = await redis([["ZRANGEBYSCORE", K.all, String(min - 86400000), timeMax ? String(max) : "+inf"]]);
    if (!ids || !ids.length) return [];
    const out = [];
    for (let i = 0; i < ids.length; i += 200) {
      const [vals] = await redis([["MGET", ...ids.slice(i, i + 200).map(K.ev)]]);
      for (const v of vals || []) if (v) out.push(JSON.parse(v));
    }
    events = out;
  } else {
    events = await locked(readAll);
  }
  return events.filter((e) => e.status !== "cancelled" && t(e, "end") > min && t(e, "start") < max)
    .sort((a, b) => t(a, "start") - t(b, "start"));
}

export async function insertEvent(_cal, body) {
  const now = new Date().toISOString();
  const ev = { ...body, id: newId(), status: "confirmed", created: now, updated: now };
  if (backend() === "redis") await rSave(ev, true);
  else await locked(() => { const all = readAll(); all.push(ev); writeAll(all); });
  return ev;
}

export async function getEvent(_cal, id) {
  if (backend() === "redis") return rGet(id);
  const ev = (await locked(readAll)).find((e) => e.id === id);
  if (!ev) throw notFound();
  return ev;
}

export async function patchEvent(_cal, id, body) {
  if (backend() === "redis") { const ev = merge(await rGet(id), body); await rSave(ev, false); return ev; }
  return locked(() => {
    const all = readAll(); const i = all.findIndex((e) => e.id === id);
    if (i < 0) throw notFound();
    all[i] = merge(all[i], body); writeAll(all); return all[i];
  });
}

export async function deleteEvent(_cal, id) {
  if (backend() === "redis") {
    const ev = await rGet(id);
    const code = ev.extendedProperties && ev.extendedProperties.private && ev.extendedProperties.private.code;
    await redis([["DEL", K.ev(id)], ["ZREM", K.all, id], ...(code ? [["DEL", K.code(code)]] : [])]);
    return null;
  }
  return locked(() => {
    const all = readAll(); const i = all.findIndex((e) => e.id === id);
    if (i < 0) throw notFound();
    all.splice(i, 1); writeAll(all); return null;
  });
}

/** Turnos futuros con ese código de reserva. */
export async function findByCode(code) {
  let events;
  if (backend() === "redis") {
    const [id] = await redis([["GET", K.code(code)]]);
    if (!id) return [];
    try { events = [await rGet(id)]; } catch { return []; }
  } else {
    events = (await locked(readAll)).filter((e) => e.extendedProperties && e.extendedProperties.private && e.extendedProperties.private.code === code);
  }
  const now = Date.now();
  return events.filter((e) => e.status !== "cancelled" && t(e, "end") > now).map((event) => ({ cal: { id: "propia", staff: null }, event }));
}
