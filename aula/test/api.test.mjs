import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { crearApp } from "../server.mjs";

const archivo = join(mkdtempSync(join(tmpdir(), "aula-")), "db.json");
const server = createServer(crearApp({ archivo, hoy: () => "2026-03-02" }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(() => server.close());

function cliente() {
  let cookie = "";
  return async (metodo, path, body) => {
    const r = await fetch(base + path, { method: metodo, headers: { "Content-Type": "application/json", cookie }, body: body ? JSON.stringify(body) : undefined });
    const sc = r.headers.get("set-cookie");
    if (sc) cookie = sc.split(";")[0];
    const type = r.headers.get("content-type") || "";
    return { status: r.status, data: type.includes("json") ? await r.json() : await r.text() };
  };
}

const dir = cliente();
const doc = cliente();
const otra = cliente();
let codigo, cursoId, unidadId, claseId;

test("registro de directivo crea la escuela", async () => {
  const r = await dir("POST", "/api/registro", { nombre: "Ana", email: "ana@escuela.edu", password: "clave-segura", escuela: "Escuela 12" });
  assert.equal(r.status, 201);
  const yo = await dir("GET", "/api/yo");
  assert.equal(yo.data.usuario.rol, "directivo");
  codigo = yo.data.escuela.codigo;
  assert.ok(codigo);
  const cal = await dir("PUT", "/api/escuela", { calendario: { inicio: "2026-03-02", fin: "2026-07-10", feriados: [{ fecha: "2026-03-24", motivo: "Día de la Memoria" }] } });
  assert.equal(cal.status, 200);
});

test("docente se une con el código", async () => {
  assert.equal((await doc("POST", "/api/registro", { nombre: "Beto", email: "beto@escuela.edu", password: "corta", codigo })).status, 400);
  const r = await doc("POST", "/api/registro", { nombre: "Beto", email: "beto@escuela.edu", password: "clave-segura", codigo });
  assert.equal(r.status, 201);
  assert.equal(r.data.usuario.rol, "docente");
  assert.equal((await doc("POST", "/api/registro", { nombre: "X", email: "beto@escuela.edu", password: "clave-segura", codigo })).status, 409);
});

test("sin sesión no hay acceso", async () => {
  assert.equal((await cliente()("GET", "/api/cursos")).status, 401);
});

test("docente arma curso, unidad, secuencia y clase", async () => {
  const c = await doc("POST", "/api/cursos", { nombre: "3° A", materia: "Matemática", horario: [{ dia: 1, inicio: "08:00", fin: "09:20" }, { dia: 3, inicio: "10:00", fin: "11:20" }] });
  assert.equal(c.status, 201);
  cursoId = c.data.curso.id;
  assert.equal((await doc("POST", "/api/cursos", { nombre: "Mal", horario: [{ dia: 1, inicio: "10:00", fin: "09:00" }] })).status, 400);

  const u = await doc("POST", "/api/unidades", { cursoId, titulo: "Fracciones" });
  unidadId = u.data.unidad.id;
  const s = await doc("POST", `/api/unidades/${unidadId}/secuencia`, { clases: 4 });
  assert.equal(s.data.clases.length, 4);

  const b = await doc("POST", "/api/asistente/clase", { tema: "Fracciones equivalentes", duracion: 80 });
  const cl = await doc("POST", "/api/clases", { unidadId, ...b.data.borrador, encuentros: 2 });
  assert.equal(cl.status, 201);
  claseId = cl.data.clase.id;

  const det = await doc("GET", `/api/cursos/${cursoId}`);
  assert.equal(det.data.clases.length, 5);
  assert.equal(det.data.proyeccion.asignaciones.length, 6);
  assert.equal(det.data.proyeccion.asignaciones[0].fecha, "2026-03-02");
});

test("agenda de la semana muestra qué clase toca", async () => {
  const r = await doc("GET", "/api/agenda?desde=2026-03-02&dias=7");
  assert.equal(r.data.items.length, 2);
  assert.match(r.data.items[0].clase.titulo, /introducción/);
});

test("suspender un día corre el plan", async () => {
  const antes = (await doc("GET", `/api/cursos/${cursoId}`)).data.proyeccion.asignaciones[1].fecha;
  const s = await doc("POST", "/api/suspensiones", { fecha: antes, cursoId, motivo: "Acto" });
  assert.equal(s.status, 201);
  const despues = (await doc("GET", `/api/cursos/${cursoId}`)).data.proyeccion.asignaciones[1].fecha;
  assert.ok(despues > antes);
  // Un docente no puede suspender toda la escuela
  assert.equal((await doc("POST", "/api/suspensiones", { fecha: "2026-03-10" })).status, 403);
});

test("marcar como dictada y registrar lo que pasó", async () => {
  const det = (await doc("GET", `/api/cursos/${cursoId}`)).data;
  const primera = det.proyeccion.asignaciones[0].claseId;
  assert.equal((await doc("POST", `/api/clases/${primera}/estado`, { estado: "dictada", fecha: "2026-04-01" })).status, 400);
  const r = await doc("POST", `/api/clases/${primera}/estado`, { estado: "dictada", registro: "Faltó tiempo para el cierre" });
  assert.equal(r.data.clase.fechaDictada, "2026-03-02");
  assert.equal((await doc("GET", `/api/cursos/${cursoId}`)).data.proyeccion.resumen.dictadas, 1);
});

test("directivo ve los cursos (solo lectura) y el avance del equipo", async () => {
  const r = await dir("GET", `/api/cursos/${cursoId}`);
  assert.equal(r.status, 200);
  assert.equal(r.data.editable, false);
  assert.equal((await dir("PUT", `/api/cursos/${cursoId}`, { nombre: "X" })).status, 403);
  const eq = await dir("GET", "/api/equipo");
  const beto = eq.data.docentes.find((d) => d.nombre === "Beto");
  assert.equal(beto.cursos[0].dictadas, 1);
  assert.equal((await doc("GET", "/api/equipo")).status, 403);
});

test("otra escuela no ve nada", async () => {
  await otra("POST", "/api/registro", { nombre: "Caro", email: "caro@otra.edu", password: "clave-segura", escuela: "Otra" });
  assert.equal((await otra("GET", `/api/cursos/${cursoId}`)).status, 404);
  assert.equal((await otra("PUT", `/api/clases/${claseId}`, { titulo: "hack" })).status, 404);
  assert.equal((await otra("GET", "/api/plantillas")).data.plantillas.length, 0);
});

test("banco de clases y duplicar curso", async () => {
  const p = await doc("POST", "/api/plantillas", { claseId, materia: "Matemática" });
  assert.equal(p.status, 201);
  assert.equal((await dir("GET", "/api/plantillas")).data.plantillas[0].autor, "Beto");
  const d = await doc("POST", `/api/cursos/${cursoId}/duplicar`, { nombre: "3° B" });
  const det = (await doc("GET", `/api/cursos/${d.data.curso.id}`)).data;
  assert.equal(det.clases.length, 5);
  assert.ok(det.clases.every((c) => c.estado === "pendiente"));
});

test("calendario .ics", async () => {
  const r = await doc("GET", `/api/cursos/${cursoId}/calendario.ics`);
  assert.equal(r.status, 200);
  assert.match(r.data, /BEGIN:VEVENT/);
});

test("CSRF: rechaza otro origen", async () => {
  const r = await fetch(base + "/api/login", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://malo.com" }, body: "{}" });
  assert.equal(r.status, 403);
});

test("login, logout y la contraseña no se guarda en texto plano", async () => {
  const c = cliente();
  assert.equal((await c("POST", "/api/login", { email: "beto@escuela.edu", password: "mal" })).status, 401);
  assert.equal((await c("POST", "/api/login", { email: "BETO@escuela.edu", password: "clave-segura" })).status, 200);
  assert.equal((await c("GET", "/api/yo")).status, 200);
  await c("POST", "/api/logout");
  assert.equal((await c("GET", "/api/yo")).status, 401);
  await new Promise((r) => setTimeout(r, 50));
  assert.ok(!readFileSync(archivo, "utf8").includes("clave-segura"));
});
