// API de AulaPlan. Cada ruta recibe { req, body, params, query, usuario } y devuelve
// { status, json } o { status, text, type }. Los permisos se chequean acá, en el servidor.
import { nuevoId } from "./store.js";
import { hashPassword, checkPassword, crearSesion, cerrarSesion, publico } from "./auth.js";
import { proyectar, encuentros, diasSinClase, isDate, isTime, addDays, today, minutes, ics } from "./calendario.js";
import { borradorClase, secuencia, METODOLOGIAS } from "./asistente.js";
import { randomBytes } from "node:crypto";

export class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}
const fallar = (status, msg) => { throw new HttpError(status, msg); };

// ---------- validación ----------
const txt = (v, max = 2000) => String(v ?? "").trim().slice(0, max);
function obligatorio(v, campo, max = 200) {
  const s = txt(v, max);
  if (!s) fallar(400, `Falta ${campo}`);
  return s;
}
const COLORES = ["#2563eb", "#16a34a", "#dc2626", "#9333ea", "#ea580c", "#0891b2", "#ca8a04", "#db2777"];
const CAMPOS_CLASE = { titulo: 200, tema: 200, etapa: 60, objetivos: 2000, contenidos: 2000, inicio: 3000, desarrollo: 5000, cierre: 3000, recursos: 2000, evaluacion: 2000, notasDocente: 3000, metodologia: 40 };

function validarHorario(h) {
  if (!Array.isArray(h)) return [];
  if (h.length > 20) fallar(400, "Demasiados bloques en el horario");
  return h.map((b) => {
    const dia = Number(b.dia);
    if (!Number.isInteger(dia) || dia < 0 || dia > 6) fallar(400, "Día inválido en el horario");
    if (!isTime(b.inicio) || !isTime(b.fin) || minutes(b.fin) <= minutes(b.inicio)) fallar(400, "Horario inválido: revisá inicio y fin");
    return { dia, inicio: b.inicio, fin: b.fin };
  });
}

function datosClase(body, previo = {}) {
  const c = { ...previo };
  for (const [k, max] of Object.entries(CAMPOS_CLASE)) if (k in body) c[k] = txt(body[k], max);
  if ("duracion" in body) c.duracion = Math.max(0, Math.min(600, Math.round(Number(body.duracion) || 0)));
  if ("encuentros" in body) c.encuentros = Math.max(1, Math.min(10, Math.round(Number(body.encuentros) || 1)));
  if (!c.titulo) fallar(400, "Falta el título de la clase");
  return c;
}

// ---------- permisos ----------
function curso(db, id, usuario, editar = false) {
  const c = db.cursos.find((x) => x.id === id);
  if (!c || c.escuelaId !== usuario.escuelaId) fallar(404, "Curso no encontrado");
  const esDueño = c.docenteId === usuario.id;
  if (editar && !esDueño) fallar(403, "Solo el docente del curso puede modificarlo");
  if (!esDueño && usuario.rol !== "directivo") fallar(404, "Curso no encontrado");
  return c;
}
const escuelaDe = (db, u) => db.escuelas.find((e) => e.id === u.escuelaId);
const soloDirectivo = (u) => { if (u.rol !== "directivo") fallar(403, "Solo para equipo directivo"); };

function proyeccionDe(db, c, hoy) {
  return proyectar({
    curso: c,
    escuela: escuelaDe(db, { escuelaId: c.escuelaId }),
    unidades: db.unidades.filter((u) => u.cursoId === c.id),
    clases: db.clases.filter((x) => x.cursoId === c.id),
    suspensiones: db.suspensiones.filter((s) => s.escuelaId === c.escuelaId),
    hoy,
  });
}

function reordenar(lista, item, dir) {
  const orden = lista.sort((a, b) => a.orden - b.orden);
  const i = orden.findIndex((x) => x.id === item.id);
  const j = i + (dir === "arriba" ? -1 : 1);
  if (j < 0 || j >= orden.length) return;
  [orden[i].orden, orden[j].orden] = [orden[j].orden, orden[i].orden];
}
const siguienteOrden = (lista) => lista.reduce((m, x) => Math.max(m, x.orden || 0), 0) + 1;
const codigoInvitacion = () => randomBytes(4).toString("hex").toUpperCase();

// ---------- rutas ----------
export function crearApi(store, { hoy = () => today() } = {}) {
  const rutas = [];
  const ruta = (metodo, patron, fn, { publica = false } = {}) => {
    const re = new RegExp("^" + patron.replace(/:(\w+)/g, "(?<$1>[\\w-]+)") + "$");
    rutas.push({ metodo, re, fn, publica });
  };
  const leer = () => store.get();

  // --- cuentas ---
  ruta("POST", "/api/registro", async ({ body }) => {
    const nombre = obligatorio(body.nombre, "tu nombre", 100);
    const email = obligatorio(body.email, "el email", 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fallar(400, "El email no es válido");
    const pass = String(body.password || "");
    if (pass.length < 8) fallar(400, "La contraseña tiene que tener al menos 8 caracteres");
    return store.update((db) => {
      if (db.usuarios.some((u) => u.email === email)) fallar(409, "Ya existe una cuenta con ese email");
      let escuela, rol;
      if (body.codigo) {
        escuela = db.escuelas.find((e) => e.codigo === txt(body.codigo, 20).toUpperCase());
        if (!escuela) fallar(400, "El código de la escuela no es válido");
        rol = "docente";
      } else {
        const anio = hoy().slice(0, 4);
        escuela = { id: nuevoId("esc"), nombre: obligatorio(body.escuela, "el nombre de la escuela", 150), codigo: codigoInvitacion(),
          calendario: { inicio: `${anio}-03-01`, fin: `${anio}-12-15`, feriados: [] } };
        db.escuelas.push(escuela);
        rol = "directivo";
      }
      const u = { id: nuevoId("usr"), nombre, email, pass: hashPassword(pass), rol, escuelaId: escuela.id, creado: Date.now() };
      db.usuarios.push(u);
      return { status: 201, json: { usuario: publico(u) }, sesion: crearSesion(db, u.id) };
    });
  }, { publica: true });

  ruta("POST", "/api/login", async ({ body }) => {
    const email = txt(body.email, 200).toLowerCase();
    const u = leer().usuarios.find((x) => x.email === email);
    if (!u || !checkPassword(body.password, u.pass)) fallar(401, "Email o contraseña incorrectos");
    return store.update((db) => ({ status: 200, json: { usuario: publico(u) }, sesion: crearSesion(db, u.id) }));
  }, { publica: true });

  ruta("POST", "/api/logout", async ({ token }) => {
    await store.update((db) => cerrarSesion(db, token));
    return { status: 200, json: { ok: true }, sesion: "" };
  }, { publica: true });

  ruta("GET", "/api/yo", ({ usuario }) => {
    const db = leer();
    const e = escuelaDe(db, usuario);
    return { json: { usuario: publico(usuario), escuela: { id: e.id, nombre: e.nombre, calendario: e.calendario, codigo: usuario.rol === "directivo" ? e.codigo : undefined }, hoy: hoy() } };
  });

  // --- escuela y calendario escolar ---
  ruta("PUT", "/api/escuela", ({ body, usuario }) => {
    soloDirectivo(usuario);
    return store.update((db) => {
      const e = escuelaDe(db, usuario);
      if ("nombre" in body) e.nombre = obligatorio(body.nombre, "el nombre", 150);
      if (body.calendario) {
        const { inicio, fin, feriados = [] } = body.calendario;
        if (!isDate(inicio) || !isDate(fin) || fin <= inicio) fallar(400, "Revisá las fechas de inicio y fin del ciclo lectivo");
        if (!Array.isArray(feriados) || feriados.length > 200) fallar(400, "Lista de feriados inválida");
        e.calendario = { inicio, fin, feriados: feriados.filter((f) => isDate(f.fecha)).map((f) => ({ fecha: f.fecha, motivo: txt(f.motivo, 100) || "Feriado" })).sort((a, b) => a.fecha.localeCompare(b.fecha)) };
      }
      if (body.nuevoCodigo) e.codigo = codigoInvitacion();
      return { json: { escuela: e } };
    });
  });

  ruta("GET", "/api/equipo", ({ usuario }) => {
    soloDirectivo(usuario);
    const db = leer();
    const h = hoy();
    const docentes = db.usuarios.filter((u) => u.escuelaId === usuario.escuelaId).map((u) => {
      const cursos = db.cursos.filter((c) => c.docenteId === u.id).map((c) => ({ id: c.id, nombre: c.nombre, materia: c.materia, ...proyeccionDe(db, c, h).resumen }));
      return { ...publico(u), cursos };
    });
    return { json: { docentes } };
  });

  // --- cursos ---
  ruta("GET", "/api/cursos", ({ usuario }) => {
    const db = leer();
    const h = hoy();
    const lista = db.cursos.filter((c) => c.escuelaId === usuario.escuelaId && (c.docenteId === usuario.id))
      .map((c) => ({ ...c, resumen: proyeccionDe(db, c, h).resumen }));
    return { json: { cursos: lista } };
  });

  ruta("POST", "/api/cursos", ({ body, usuario }) => store.update((db) => {
    const propios = db.cursos.filter((c) => c.docenteId === usuario.id);
    if (propios.length >= 60) fallar(400, "Llegaste al máximo de cursos");
    const c = { id: nuevoId("cur"), escuelaId: usuario.escuelaId, docenteId: usuario.id,
      nombre: obligatorio(body.nombre, "el nombre del curso", 100), materia: txt(body.materia, 100),
      color: COLORES.includes(body.color) ? body.color : COLORES[propios.length % COLORES.length],
      horario: validarHorario(body.horario), creado: Date.now() };
    db.cursos.push(c);
    return { status: 201, json: { curso: c } };
  }));

  ruta("GET", "/api/cursos/:id", ({ params, usuario }) => {
    const db = leer();
    const c = curso(db, params.id, usuario);
    const docente = db.usuarios.find((u) => u.id === c.docenteId);
    return { json: {
      curso: c, docente: docente?.nombre, editable: c.docenteId === usuario.id,
      unidades: db.unidades.filter((u) => u.cursoId === c.id).sort((a, b) => a.orden - b.orden),
      clases: db.clases.filter((x) => x.cursoId === c.id),
      proyeccion: proyeccionDe(db, c, hoy()),
    } };
  });

  ruta("PUT", "/api/cursos/:id", ({ params, body, usuario }) => store.update((db) => {
    const c = curso(db, params.id, usuario, true);
    if ("nombre" in body) c.nombre = obligatorio(body.nombre, "el nombre del curso", 100);
    if ("materia" in body) c.materia = txt(body.materia, 100);
    if (COLORES.includes(body.color)) c.color = body.color;
    if ("horario" in body) c.horario = validarHorario(body.horario);
    return { json: { curso: c } };
  }));

  ruta("DELETE", "/api/cursos/:id", ({ params, usuario }) => store.update((db) => {
    const c = curso(db, params.id, usuario, true);
    db.cursos = db.cursos.filter((x) => x.id !== c.id);
    db.unidades = db.unidades.filter((x) => x.cursoId !== c.id);
    db.clases = db.clases.filter((x) => x.cursoId !== c.id);
    db.suspensiones = db.suspensiones.filter((x) => x.cursoId !== c.id);
    return { json: { ok: true } };
  }));

  // Reutilizar una planificación en otra división (ej.: 3°A -> 3°B). Copia unidades y clases como pendientes.
  ruta("POST", "/api/cursos/:id/duplicar", ({ params, body, usuario }) => store.update((db) => {
    const c = curso(db, params.id, usuario);
    const nuevo = { ...structuredClone(c), id: nuevoId("cur"), docenteId: usuario.id, nombre: obligatorio(body.nombre, "el nombre del curso nuevo", 100),
      horario: "horario" in body ? validarHorario(body.horario) : c.horario, creado: Date.now() };
    db.cursos.push(nuevo);
    const mapa = new Map();
    for (const u of db.unidades.filter((x) => x.cursoId === c.id)) {
      const id = nuevoId("uni"); mapa.set(u.id, id);
      db.unidades.push({ ...u, id, cursoId: nuevo.id });
    }
    for (const x of db.clases.filter((y) => y.cursoId === c.id)) {
      db.clases.push({ ...x, id: nuevoId("cla"), cursoId: nuevo.id, unidadId: mapa.get(x.unidadId) || null, estado: "pendiente", fechaDictada: null, registro: "" });
    }
    return { status: 201, json: { curso: nuevo } };
  }));

  ruta("GET", "/api/cursos/:id/calendario.ics", ({ params, usuario }) => {
    const db = leer();
    const c = curso(db, params.id, usuario);
    const p = proyeccionDe(db, c, hoy());
    return { text: ics(c, p, new Map(db.clases.map((x) => [x.id, x]))), type: "text/calendar; charset=utf-8",
      headers: { "Content-Disposition": `attachment; filename="${c.nombre.replace(/[^\w-]+/g, "_")}.ics"` } };
  });

  // --- unidades ---
  ruta("POST", "/api/unidades", ({ body, usuario }) => store.update((db) => {
    const c = curso(db, txt(body.cursoId, 40), usuario, true);
    const hermanas = db.unidades.filter((u) => u.cursoId === c.id);
    if (hermanas.length >= 40) fallar(400, "Demasiadas unidades en el curso");
    const u = { id: nuevoId("uni"), cursoId: c.id, titulo: obligatorio(body.titulo, "el título de la unidad"), objetivos: txt(body.objetivos), orden: siguienteOrden(hermanas) };
    db.unidades.push(u);
    return { status: 201, json: { unidad: u } };
  }));

  const unidad = (db, id, usuario) => {
    const u = db.unidades.find((x) => x.id === id);
    if (!u) fallar(404, "Unidad no encontrada");
    curso(db, u.cursoId, usuario, true);
    return u;
  };

  ruta("PUT", "/api/unidades/:id", ({ params, body, usuario }) => store.update((db) => {
    const u = unidad(db, params.id, usuario);
    if ("titulo" in body) u.titulo = obligatorio(body.titulo, "el título de la unidad");
    if ("objetivos" in body) u.objetivos = txt(body.objetivos);
    return { json: { unidad: u } };
  }));

  ruta("DELETE", "/api/unidades/:id", ({ params, usuario }) => store.update((db) => {
    const u = unidad(db, params.id, usuario);
    db.unidades = db.unidades.filter((x) => x.id !== u.id);
    db.clases = db.clases.filter((x) => x.unidadId !== u.id);
    return { json: { ok: true } };
  }));

  ruta("POST", "/api/unidades/:id/mover", ({ params, body, usuario }) => store.update((db) => {
    const u = unidad(db, params.id, usuario);
    reordenar(db.unidades.filter((x) => x.cursoId === u.cursoId), u, body.dir);
    return { json: { ok: true } };
  }));

  // Arma de una vez la secuencia de clases de una unidad (borradores que el docente completa).
  ruta("POST", "/api/unidades/:id/secuencia", ({ params, body, usuario }) => store.update((db) => {
    const u = unidad(db, params.id, usuario);
    const hermanas = db.clases.filter((x) => x.unidadId === u.id);
    let orden = siguienteOrden(hermanas);
    let pasos;
    try { pasos = secuencia({ tema: body.tema || u.titulo, clases: body.clases }); } catch (e) { fallar(400, e.message); }
    const creadas = pasos.map((p) => ({ id: nuevoId("cla"), cursoId: u.cursoId, unidadId: u.id, titulo: p.titulo, tema: p.tema, etapa: p.etapa, orden: orden++, estado: "pendiente", encuentros: 1 }));
    db.clases.push(...creadas);
    return { status: 201, json: { clases: creadas } };
  }));

  // --- clases (planes de lección) ---
  const clase = (db, id, usuario, editar = true) => {
    const c = db.clases.find((x) => x.id === id);
    if (!c) fallar(404, "Clase no encontrada");
    curso(db, c.cursoId, usuario, editar);
    return c;
  };

  ruta("POST", "/api/clases", ({ body, usuario }) => store.update((db) => {
    const u = unidad(db, txt(body.unidadId, 40), usuario);
    const hermanas = db.clases.filter((x) => x.unidadId === u.id);
    if (hermanas.length >= 100) fallar(400, "Demasiadas clases en la unidad");
    const c = { id: nuevoId("cla"), cursoId: u.cursoId, unidadId: u.id, orden: siguienteOrden(hermanas), estado: "pendiente", encuentros: 1, ...datosClase(body) };
    db.clases.push(c);
    return { status: 201, json: { clase: c } };
  }));

  ruta("GET", "/api/clases/:id", ({ params, usuario }) => {
    const db = leer();
    return { json: { clase: clase(db, params.id, usuario, false) } };
  });

  ruta("PUT", "/api/clases/:id", ({ params, body, usuario }) => store.update((db) => {
    const c = clase(db, params.id, usuario);
    Object.assign(c, datosClase(body, c));
    if ("unidadId" in body && body.unidadId !== c.unidadId) {
      const destino = unidad(db, txt(body.unidadId, 40), usuario);
      if (destino.cursoId !== c.cursoId) fallar(400, "La unidad es de otro curso");
      c.unidadId = destino.id;
      c.orden = siguienteOrden(db.clases.filter((x) => x.unidadId === destino.id && x.id !== c.id));
    }
    return { json: { clase: c } };
  }));

  ruta("DELETE", "/api/clases/:id", ({ params, usuario }) => store.update((db) => {
    const c = clase(db, params.id, usuario);
    db.clases = db.clases.filter((x) => x.id !== c.id);
    return { json: { ok: true } };
  }));

  ruta("POST", "/api/clases/:id/mover", ({ params, body, usuario }) => store.update((db) => {
    const c = clase(db, params.id, usuario);
    reordenar(db.clases.filter((x) => x.unidadId === c.unidadId), c, body.dir);
    return { json: { ok: true } };
  }));

  // Registro de lo que pasó: marca la clase como dictada (con fecha y notas) o la vuelve a pendiente.
  ruta("POST", "/api/clases/:id/estado", ({ params, body, usuario }) => store.update((db) => {
    const c = clase(db, params.id, usuario);
    if (body.estado === "dictada") {
      const fecha = body.fecha || hoy();
      if (!isDate(fecha)) fallar(400, "Fecha inválida");
      if (fecha > hoy()) fallar(400, "No se puede marcar como dictada una clase futura");
      Object.assign(c, { estado: "dictada", fechaDictada: fecha, registro: txt(body.registro, 3000) });
    } else if (body.estado === "pendiente") {
      Object.assign(c, { estado: "pendiente", fechaDictada: null });
    } else fallar(400, "Estado inválido");
    return { json: { clase: c } };
  }));

  // --- agenda (semana del docente) ---
  ruta("GET", "/api/agenda", ({ query, usuario }) => {
    const db = leer();
    const h = hoy();
    const desde = isDate(query.desde) ? query.desde : h;
    const dias = Math.max(1, Math.min(31, Number(query.dias) || 7));
    const hasta = addDays(desde, dias - 1);
    const items = [];
    for (const c of db.cursos.filter((x) => x.docenteId === usuario.id)) {
      const escuela = escuelaDe(db, usuario);
      const sus = db.suspensiones.filter((s) => s.escuelaId === c.escuelaId);
      const p = proyeccionDe(db, c, h);
      const porEncuentro = new Map(p.asignaciones.map((a) => [a.fecha + " " + a.inicio, a]));
      for (const e of encuentros(c, desde, hasta, diasSinClase(escuela, sus, c.id))) {
        const a = porEncuentro.get(e.fecha + " " + e.inicio);
        const cl = a && db.clases.find((x) => x.id === a.claseId);
        items.push({ ...e, curso: { id: c.id, nombre: c.nombre, materia: c.materia, color: c.color },
          clase: cl ? { id: cl.id, titulo: cl.titulo, estado: cl.estado, parte: a.parte, partes: a.partes, objetivos: cl.objetivos, recursos: cl.recursos } : null });
      }
    }
    items.sort((a, b) => a.fecha.localeCompare(b.fecha) || minutes(a.inicio) - minutes(b.inicio));
    return { json: { desde, hasta, hoy: h, items } };
  });

  // --- suspensiones (paro, acto, jornada, salida educativa...) ---
  ruta("GET", "/api/suspensiones", ({ usuario }) => {
    const db = leer();
    const mios = new Set(db.cursos.filter((c) => c.docenteId === usuario.id).map((c) => c.id));
    return { json: { suspensiones: db.suspensiones.filter((s) => s.escuelaId === usuario.escuelaId && (!s.cursoId || mios.has(s.cursoId) || usuario.rol === "directivo")) } };
  });

  ruta("POST", "/api/suspensiones", ({ body, usuario }) => store.update((db) => {
    if (!isDate(body.fecha)) fallar(400, "Fecha inválida");
    let cursoId = null;
    if (body.cursoId) cursoId = curso(db, txt(body.cursoId, 40), usuario, true).id;
    else soloDirectivo(usuario); // suspender toda la escuela es del equipo directivo
    if (db.suspensiones.filter((s) => s.escuelaId === usuario.escuelaId).length >= 2000) fallar(400, "Demasiadas suspensiones cargadas");
    const s = { id: nuevoId("sus"), escuelaId: usuario.escuelaId, cursoId, fecha: body.fecha, motivo: txt(body.motivo, 100) || "Sin clases", autorId: usuario.id };
    db.suspensiones.push(s);
    return { status: 201, json: { suspension: s } };
  }));

  ruta("DELETE", "/api/suspensiones/:id", ({ params, usuario }) => store.update((db) => {
    const s = db.suspensiones.find((x) => x.id === params.id && x.escuelaId === usuario.escuelaId);
    if (!s) fallar(404, "No encontrada");
    if (s.cursoId) curso(db, s.cursoId, usuario, true); else soloDirectivo(usuario);
    db.suspensiones = db.suspensiones.filter((x) => x.id !== s.id);
    return { json: { ok: true } };
  }));

  // --- banco de clases compartido en la escuela ---
  ruta("GET", "/api/plantillas", ({ usuario }) => {
    const db = leer();
    return { json: { plantillas: db.plantillas.filter((p) => p.escuelaId === usuario.escuelaId).map((p) => ({ ...p, autor: db.usuarios.find((u) => u.id === p.autorId)?.nombre })) } };
  });

  ruta("POST", "/api/plantillas", ({ body, usuario }) => store.update((db) => {
    let datos;
    if (body.claseId) {
      const c = clase(db, txt(body.claseId, 40), usuario, false);
      datos = Object.fromEntries(Object.keys(CAMPOS_CLASE).concat("duracion", "encuentros").filter((k) => k in c).map((k) => [k, c[k]]));
    } else datos = datosClase(body);
    if (db.plantillas.filter((p) => p.escuelaId === usuario.escuelaId).length >= 2000) fallar(400, "El banco de clases está lleno");
    const p = { id: nuevoId("pla"), escuelaId: usuario.escuelaId, autorId: usuario.id, materia: txt(body.materia, 100), ...datos, creado: Date.now() };
    db.plantillas.push(p);
    return { status: 201, json: { plantilla: p } };
  }));

  ruta("DELETE", "/api/plantillas/:id", ({ params, usuario }) => store.update((db) => {
    const p = db.plantillas.find((x) => x.id === params.id && x.escuelaId === usuario.escuelaId);
    if (!p) fallar(404, "No encontrada");
    if (p.autorId !== usuario.id && usuario.rol !== "directivo") fallar(403, "Solo quien la compartió puede borrarla");
    db.plantillas = db.plantillas.filter((x) => x.id !== p.id);
    return { json: { ok: true } };
  }));

  // --- asistente ---
  ruta("GET", "/api/asistente/metodologias", () => ({ json: { metodologias: Object.entries(METODOLOGIAS).map(([id, m]) => ({ id, nombre: m.nombre })) } }));
  ruta("POST", "/api/asistente/clase", ({ body }) => {
    try { return { json: { borrador: borradorClase(body) } }; } catch (e) { fallar(400, e.message); }
  });

  /** Busca la ruta. Devuelve { fn, params, publica } o null (404) / "metodo" (405). */
  return function resolver(metodo, path) {
    let existe = false;
    for (const r of rutas) {
      const m = r.re.exec(path);
      if (!m) continue;
      existe = true;
      if (r.metodo === metodo) return { fn: r.fn, params: m.groups || {}, publica: r.publica };
    }
    return existe ? "metodo" : null;
  };
}
