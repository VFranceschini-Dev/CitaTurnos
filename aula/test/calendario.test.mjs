import test from "node:test";
import assert from "node:assert/strict";
import { proyectar, encuentros, mondayOf, isDate, ics } from "../lib/calendario.js";
import { borradorClase, repartir, secuencia } from "../lib/asistente.js";

// Curso con clases lunes y miércoles. El ciclo empieza el lunes 2 de marzo de 2026.
const curso = { id: "c1", nombre: "3° A", horario: [{ dia: 1, inicio: "08:00", fin: "09:20" }, { dia: 3, inicio: "10:00", fin: "11:20" }] };
const escuela = { calendario: { inicio: "2026-03-02", fin: "2026-03-31", feriados: [{ fecha: "2026-03-23", motivo: "Feriado puente" }, { fecha: "2026-03-24", motivo: "Día de la Memoria" }] } };
const unidades = [{ id: "u1", orden: 1 }, { id: "u2", orden: 2 }];
const clases = [
  { id: "a", cursoId: "c1", unidadId: "u1", orden: 1, titulo: "A" },
  { id: "b", cursoId: "c1", unidadId: "u1", orden: 2, titulo: "B", encuentros: 2 },
  { id: "c", cursoId: "c1", unidadId: "u2", orden: 1, titulo: "C" },
];

test("fechas", () => {
  assert.equal(mondayOf("2026-03-05"), "2026-03-02");
  assert.equal(mondayOf("2026-03-08"), "2026-03-02");
  assert.ok(isDate("2026-02-28"));
  assert.ok(!isDate("2026-02-30"));
});

test("encuentros según horario y feriados", () => {
  const e = encuentros(curso, "2026-03-02", "2026-03-31");
  assert.equal(e.length, 9); // lunes 2,9,16,23,30 + miércoles 4,11,18,25
  assert.deepEqual(e.slice(0, 2).map((x) => x.fecha), ["2026-03-02", "2026-03-04"]);
});

test("proyección en orden de unidad y clase, con clases de varios encuentros", () => {
  const p = proyectar({ curso, escuela, unidades, clases, hoy: "2026-03-02" });
  assert.deepEqual(p.asignaciones.map((a) => [a.claseId, a.fecha]), [["a", "2026-03-02"], ["b", "2026-03-04"], ["b", "2026-03-09"], ["c", "2026-03-11"]]);
  assert.equal(p.resumen.encuentrosRestantes, 8); // 9 menos el lunes 23 feriado
  assert.equal(p.resumen.margen, 4);
  assert.equal(p.resumen.cierreUnidad.u1, "2026-03-09");
});

test("suspender un día corre todo lo que sigue (replanificación automática)", () => {
  const p = proyectar({ curso, escuela, unidades, clases, hoy: "2026-03-02", suspensiones: [{ fecha: "2026-03-04", motivo: "Jornada" }] });
  assert.deepEqual(p.asignaciones.map((a) => a.fecha), ["2026-03-02", "2026-03-09", "2026-03-11", "2026-03-16"]);
  assert.equal(p.suspendidos.find((s) => s.fecha === "2026-03-04").motivo, "Jornada");
});

test("una suspensión de otro curso no afecta", () => {
  const p = proyectar({ curso, escuela, unidades, clases, hoy: "2026-03-02", suspensiones: [{ fecha: "2026-03-04", cursoId: "otro" }] });
  assert.equal(p.asignaciones[1].fecha, "2026-03-04");
});

test("las dictadas quedan fijas y las pendientes arrancan desde hoy", () => {
  const cl = [{ ...clases[0], estado: "dictada", fechaDictada: "2026-03-02" }, clases[1], clases[2]];
  const p = proyectar({ curso, escuela, unidades, clases: cl, hoy: "2026-03-10" });
  assert.deepEqual(p.asignaciones.map((a) => [a.claseId, a.fecha, a.estado]), [["a", "2026-03-02", "dictada"], ["b", "2026-03-11", "pendiente"], ["b", "2026-03-16", "pendiente"], ["c", "2026-03-18", "pendiente"]]);
  assert.equal(p.resumen.avance, 33);
});

test("avisa cuando no alcanzan los encuentros", () => {
  const muchas = Array.from({ length: 12 }, (_, i) => ({ id: "x" + i, cursoId: "c1", unidadId: "u1", orden: i }));
  const p = proyectar({ curso, escuela, unidades, clases: muchas, hoy: "2026-03-02" });
  assert.equal(p.sinUbicar.length, 4);
  assert.equal(p.resumen.margen, -4);
});

test("exporta .ics", () => {
  const p = proyectar({ curso, escuela, unidades, clases, hoy: "2026-03-02" });
  const out = ics(curso, p, new Map(clases.map((c) => [c.id, c])), "America/Argentina/Buenos_Aires");
  assert.match(out, /BEGIN:VCALENDAR/);
  assert.match(out, /DTSTART;TZID=America\/Argentina\/Buenos_Aires:20260302T080000/);
  assert.match(out, /SUMMARY:3° A: B \(2\/2\)/);
});

test("asistente: reparte los minutos sin perder ninguno", () => {
  for (const total of [40, 60, 80, 120, 37]) assert.equal(repartir(total, [0.15, 0.65, 0.2]).reduce((a, b) => a + b, 0), total);
  const b = borradorClase({ tema: "fracciones equivalentes", duracion: 80, metodologia: "proyecto" });
  assert.equal(b.titulo, "Fracciones equivalentes");
  assert.match(b.desarrollo, /^\[60 min\]/);
  assert.throws(() => borradorClase({ tema: " " }));
});

test("asistente: secuencia empieza con introducción y termina con evaluación", () => {
  const s = secuencia({ tema: "Fotosíntesis", clases: 5 });
  assert.equal(s.length, 5);
  assert.match(s[0].titulo, /introducción/);
  assert.match(s[4].titulo, /evaluación/);
  assert.match(s[3].titulo, /repaso/);
});

test("asistente: secuencias largas no repiten títulos y la etapa guía el borrador", () => {
  const s = secuencia({ tema: "Geometría", clases: 12 });
  assert.equal(new Set(s.map((x) => x.titulo)).size, 12);
  const ev = borradorClase({ tema: "Geometría", etapa: "Evaluación" });
  assert.equal(ev.titulo, "Geometría: evaluación");
  assert.match(ev.desarrollo, /Foco de esta clase \(evaluación\)/);
  assert.match(ev.evaluacion, /rúbrica/);
  assert.match(borradorClase({ tema: "X", etapa: "Práctica guiada 2" }).desarrollo, /andamiaje/);
});
