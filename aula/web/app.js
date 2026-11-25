// AulaPlan · interfaz. App de una sola página con rutas por "#/".
const $ = (s, el = document) => el.querySelector(s);
const app = $("#app");
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const DIAS = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const toD = (s) => new Date(s + "T00:00:00Z");
const addDays = (s, n) => new Date(toD(s).getTime() + n * 86400000).toISOString().slice(0, 10);
const wd = (s) => toD(s).getUTCDay();
const mondayOf = (s) => addDays(s, wd(s) === 0 ? -6 : 1 - wd(s));
const fFecha = (s) => s ? `${DIAS[wd(s)].slice(0, 3)} ${Number(s.slice(8))} ${MESES[Number(s.slice(5, 7)) - 1]}` : "—";
const fLarga = (s) => `${DIAS[wd(s)]} ${Number(s.slice(8))} de ${MESES[Number(s.slice(5, 7)) - 1]}`;

let yo = null; // { usuario, escuela, hoy }
let metodologias = [];

// ---------- utilidades ----------
async function api(metodo, path, body) {
  const r = await fetch(path, { method: metodo, headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401 && !path.includes("/login")) { yo = null; location.hash = "#/entrar"; throw new Error("Iniciá sesión"); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || "Algo salió mal");
  return data;
}
const post = (p, b = {}) => api("POST", p, b);
const put = (p, b = {}) => api("PUT", p, b);
const del = (p) => api("DELETE", p, {});

function toast(msg, err = false) {
  const t = document.createElement("div");
  t.className = "toast" + (err ? " err" : "");
  t.textContent = msg;
  document.body.append(t);
  setTimeout(() => t.remove(), err ? 4500 : 2500);
}

/** Colores y barras: se aplican con JS porque la política de seguridad no permite estilos en línea. */
function pintar(root = app) {
  root.querySelectorAll("[data-c]").forEach((el) => el.style.setProperty("--c", el.dataset.c));
  root.querySelectorAll("[data-w]").forEach((el) => { el.style.width = Math.max(0, Math.min(100, Number(el.dataset.w))) + "%"; });
  root.querySelectorAll("[data-cols]").forEach((el) => el.style.setProperty("--cols", el.dataset.cols));
}

/** Ventana con un formulario. Devuelve los valores o null si se cancela. */
function pedir({ titulo, texto = "", campos = [], ok = "Aceptar", peligro = false }) {
  const dlg = $("#dlg"), form = $("#dlg-form");
  form.innerHTML = `<h2>${esc(titulo)}</h2>${texto ? `<p class="muted">${esc(texto)}</p>` : ""}
    <div class="stack">${campos.map(campoHtml).join("")}</div>
    <div class="row spread"><span></span><span class="row"><button value="cancel" formnovalidate>Cancelar</button>
    <button value="ok" class="${peligro ? "danger" : "primary"}">${esc(ok)}</button></span></div>`;
  return new Promise((resolve) => {
    dlg.onclose = () => {
      if (dlg.returnValue !== "ok") return resolve(null);
      resolve(Object.fromEntries(new FormData(form)));
    };
    dlg.returnValue = "";
    dlg.showModal();
    form.querySelector("input,textarea,select")?.focus();
  });
}
function campoHtml(c) {
  const id = "f_" + c.name;
  const req = c.required ? "required" : "";
  if (c.type === "select") return `<div><label for="${id}">${esc(c.label)}</label><select id="${id}" name="${c.name}">${c.options.map((o) => `<option value="${esc(o.value)}" ${o.value === c.value ? "selected" : ""}>${esc(o.label)}</option>`).join("")}</select></div>`;
  if (c.type === "textarea") return `<div><label for="${id}">${esc(c.label)}</label><textarea id="${id}" name="${c.name}" ${req}>${esc(c.value)}</textarea></div>`;
  return `<div><label for="${id}">${esc(c.label)}</label><input id="${id}" name="${c.name}" type="${c.type || "text"}" value="${esc(c.value ?? "")}" ${c.min ? `min="${c.min}"` : ""} ${c.max ? `max="${c.max}"` : ""} ${req}></div>`;
}
const confirmar = (titulo, texto) => pedir({ titulo, texto, ok: "Sí, borrar", peligro: true }).then(Boolean);

function margenHtml(r) {
  if (!r.total) return `<span class="pill">Sin clases planificadas</span>`;
  if (r.margen < 0) return `<span class="pill bad">Faltan ${-r.margen} encuentros</span>`;
  if (r.margen <= 2) return `<span class="pill warn">Margen justo: ${r.margen}</span>`;
  return `<span class="pill ok">${r.margen} encuentros de margen</span>`;
}

// ---------- rutas ----------
const rutas = {
  entrar: vistaEntrar, hoy: vistaHoy, semana: vistaSemana, cursos: vistaCursos, curso: vistaCurso,
  clase: vistaClase, banco: vistaBanco, escuela: vistaEscuela,
};

async function router() {
  const [, nombre = "hoy", id] = location.hash.split("/");
  if (!yo && nombre !== "entrar") {
    try { yo = await api("GET", "/api/yo"); } catch { return; }
  }
  if (yo && !metodologias.length) api("GET", "/api/asistente/metodologias").then((d) => (metodologias = d.metodologias)).catch(() => {});
  dibujarMenu(nombre);
  const vista = rutas[nombre] || vistaHoy;
  try { await vista(id); pintar(); }
  catch (e) { app.innerHTML = `<div class="alert bad">${esc(e.message)}</div>`; }
}
window.addEventListener("hashchange", router);

function dibujarMenu(actual) {
  const top = $("#top");
  top.classList.toggle("hidden", !yo);
  if (!yo) return;
  const tabs = [["hoy", "Hoy"], ["semana", "Semana"], ["cursos", "Mis cursos"], ["banco", "Banco de clases"], ["escuela", yo.usuario.rol === "directivo" ? "Escuela" : "Calendario escolar"]];
  const act = actual === "curso" || actual === "clase" ? "cursos" : actual;
  $("#tabs").innerHTML = tabs.map(([k, t]) => `<a href="#/${k}" class="${k === act ? "on" : ""}">${t}</a>`).join("");
  $("#quien").textContent = `${yo.usuario.nombre} · ${yo.escuela.nombre}`;
}
$("#salir").onclick = async () => { await post("/api/logout").catch(() => {}); yo = null; location.hash = "#/entrar"; };

// ---------- entrar / registrarse ----------
async function vistaEntrar() {
  app.innerHTML = `<div class="auth">
    <h1>AulaPlan</h1><p class="muted">Planificá tus clases, organizá la semana y llegá a fin de año con el programa completo.</p>
    <div class="card">
      <div class="row"><button class="primary" data-tab="login">Entrar</button><button data-tab="reg">Crear cuenta</button></div>
      <form id="f-login" class="stack">
        <div><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
        <div><label>Contraseña</label><input name="password" type="password" required autocomplete="current-password"></div>
        <button class="primary">Entrar</button>
      </form>
      <form id="f-reg" class="stack hidden">
        <div><label>Tu nombre</label><input name="nombre" required></div>
        <div><label>Email</label><input name="email" type="email" required autocomplete="email"></div>
        <div><label>Contraseña (mínimo 8)</label><input name="password" type="password" minlength="8" required autocomplete="new-password"></div>
        <div><label>¿Cómo te sumás?</label><select name="modo"><option value="codigo">Mi escuela ya usa AulaPlan (tengo código)</option><option value="nueva">Registrar mi escuela (soy directivo/a)</option></select></div>
        <div data-modo="codigo"><label>Código de la escuela</label><input name="codigo" placeholder="Te lo pasa el equipo directivo"></div>
        <div data-modo="nueva" class="hidden"><label>Nombre de la escuela</label><input name="escuela"></div>
        <button class="primary">Crear cuenta</button>
      </form>
    </div></div>`;
  app.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => {
    app.querySelectorAll("[data-tab]").forEach((x) => x.classList.toggle("primary", x === b));
    $("#f-login").classList.toggle("hidden", b.dataset.tab !== "login");
    $("#f-reg").classList.toggle("hidden", b.dataset.tab !== "reg");
  });
  const modo = $("#f-reg [name=modo]");
  modo.onchange = () => app.querySelectorAll("[data-modo]").forEach((el) => el.classList.toggle("hidden", el.dataset.modo !== modo.value));
  const entrar = async (fn) => { try { await fn(); yo = null; location.hash = "#/hoy"; router(); } catch (e) { toast(e.message, true); } };
  $("#f-login").onsubmit = (e) => { e.preventDefault(); entrar(() => post("/api/login", Object.fromEntries(new FormData(e.target)))); };
  $("#f-reg").onsubmit = (e) => {
    e.preventDefault();
    const d = Object.fromEntries(new FormData(e.target));
    if (d.modo === "codigo") delete d.escuela; else delete d.codigo;
    entrar(() => post("/api/registro", d));
  };
}

// ---------- hoy ----------
async function vistaHoy() {
  const { items, hoy } = await api("GET", `/api/agenda?desde=${yo.hoy}&dias=8`);
  const deHoy = items.filter((i) => i.fecha === hoy);
  const proximas = items.filter((i) => i.fecha > hoy).slice(0, 8);
  const { cursos } = await api("GET", "/api/cursos");
  const alertas = cursos.filter((c) => c.resumen.total && c.resumen.margen < 0);
  app.innerHTML = `<h1>Hola, ${esc(yo.usuario.nombre.split(" ")[0])}</h1><p class="muted">${fLarga(hoy)}</p>
    ${alertas.map((c) => `<div class="alert bad">En <a href="#/curso/${c.id}">${esc(c.nombre)}</a> te faltan ${-c.resumen.margen} encuentros para terminar lo planificado antes del ${fFecha(c.resumen.finCiclo)}. Revisá la planificación o uní clases.</div>`).join("")}
    ${!cursos.length ? `<div class="card"><h2>Empezá en 3 pasos</h2><ol><li>Creá tus cursos con su horario en <a href="#/cursos">Mis cursos</a>.</li><li>Cargá las unidades y usá el asistente para armar las clases.</li><li>AulaPlan reparte las clases en tu calendario y las corre solas si se suspende un día.</li></ol></div>` : ""}
    <h2>Hoy</h2>
    ${deHoy.length ? deHoy.map(slotGrande).join("") : `<div class="card muted">Hoy no tenés clases.</div>`}
    <h2>Próximas clases</h2>
    <div class="card"><ul class="lista">${proximas.map((i) => `<li><span class="dot" data-c="${esc(i.curso.color)}"></span><span class="small muted">${fFecha(i.fecha)} ${i.inicio}</span>
      <span class="grow"><b>${esc(i.curso.nombre)}</b> · ${i.suspendido ? `<span class="pill warn">${esc(i.suspendido)}</span>` : i.clase ? `<a href="#/clase/${i.clase.id}">${esc(i.clase.titulo)}</a>${parte(i.clase)}` : `<span class="muted">Sin clase planificada</span>`}</span></li>`).join("") || `<li class="muted">No hay clases en los próximos días.</li>`}</ul></div>`;
  enlazarDictada();
}
const parte = (c) => (c.partes > 1 ? ` <span class="pill">${c.parte}/${c.partes}</span>` : "");
function slotGrande(i) {
  if (i.suspendido) return `<div class="card color" data-c="${esc(i.curso.color)}"><b>${i.inicio}–${i.fin} · ${esc(i.curso.nombre)}</b> <span class="pill warn">${esc(i.suspendido)}</span></div>`;
  const c = i.clase;
  return `<div class="card color" data-c="${esc(i.curso.color)}">
    <div class="row spread"><b>${i.inicio}–${i.fin} · ${esc(i.curso.nombre)} ${i.curso.materia ? `<span class="muted">${esc(i.curso.materia)}</span>` : ""}</b>
    ${c ? (c.estado === "dictada" ? `<span class="pill ok">Dictada</span>` : `<button class="mini primary" data-dictada="${c.id}">Marcar dictada</button>`) : ""}</div>
    ${c ? `<h3><a href="#/clase/${c.id}">${esc(c.titulo)}</a>${parte(c)}</h3>
      ${c.objetivos ? `<p class="small"><b>Objetivos:</b> ${esc(c.objetivos).replace(/\n/g, "<br>")}</p>` : ""}
      ${c.recursos ? `<p class="small"><b>Llevar:</b> ${esc(c.recursos)}</p>` : ""}`
      : `<p class="muted">No hay clase planificada para este encuentro. <a href="#/curso/${i.curso.id}">Planificar</a></p>`}</div>`;
}
function enlazarDictada() {
  app.querySelectorAll("[data-dictada]").forEach((b) => b.onclick = async () => {
    const v = await pedir({ titulo: "¿Cómo salió la clase?", texto: "Queda registrado y la planificación se actualiza.", ok: "Guardar",
      campos: [{ name: "fecha", label: "Fecha", type: "date", value: yo.hoy, max: yo.hoy }, { name: "registro", label: "Notas (qué se hizo, qué quedó pendiente)", type: "textarea" }] });
    if (!v) return;
    try { await post(`/api/clases/${b.dataset.dictada}/estado`, { estado: "dictada", ...v }); toast("Clase registrada"); router(); } catch (e) { toast(e.message, true); }
  });
}

// ---------- semana ----------
async function vistaSemana(desdeParam) {
  const lunes = mondayOf(desdeParam || yo.hoy);
  const { items, hoy } = await api("GET", `/api/agenda?desde=${lunes}&dias=7`);
  const conSabado = items.some((i) => wd(i.fecha) === 6 || wd(i.fecha) === 0);
  const dias = Array.from({ length: conSabado ? 7 : 5 }, (_, k) => addDays(lunes, k));
  app.innerHTML = `<div class="row spread"><h1>Semana del ${fFecha(lunes)}</h1>
    <div class="row no-print"><a class="btn" href="#/semana/${addDays(lunes, -7)}">← Anterior</a><a class="btn" href="#/semana/${yo.hoy}">Esta semana</a><a class="btn" href="#/semana/${addDays(lunes, 7)}">Siguiente →</a><button data-print>Imprimir</button></div></div>
    <div class="week" data-cols="${dias.length}">${dias.map((d) => `<div class="day ${d === hoy ? "hoy" : ""}"><h3>${fFecha(d)}</h3>
      ${items.filter((i) => i.fecha === d).map((i) => `<div class="slot ${i.suspendido ? "susp" : ""} ${i.clase?.estado === "dictada" ? "dictada" : ""}" data-c="${esc(i.curso.color)}" ${i.clase ? `data-go="#/clase/${i.clase.id}"` : `data-go="#/curso/${i.curso.id}"`}>
        <div class="small muted">${i.inicio}–${i.fin}</div><b>${esc(i.curso.nombre)}</b>
        <div>${i.suspendido ? esc(i.suspendido) : i.clase ? esc(i.clase.titulo) + parte(i.clase) : `<span class="muted">Sin planificar</span>`}</div></div>`).join("") || `<p class="small muted">—</p>`}</div>`).join("")}</div>`;
  app.querySelectorAll("[data-go]").forEach((el) => el.onclick = () => { if (!el.classList.contains("susp")) location.hash = el.dataset.go; });
  $("[data-print]").onclick = () => print();
}

// ---------- cursos ----------
async function vistaCursos() {
  const { cursos } = await api("GET", "/api/cursos");
  app.innerHTML = `<div class="row spread"><h1>Mis cursos</h1><button class="primary" id="nuevo">+ Nuevo curso</button></div>
    <div class="grid">${cursos.map((c) => `<a class="card color" data-c="${esc(c.color)}" href="#/curso/${c.id}">
      <h3>${esc(c.nombre)}</h3><div class="muted small">${esc(c.materia || "")}</div>
      <div class="small">${c.horario.map((h) => `${DIAS[h.dia].slice(0, 3)} ${h.inicio}`).join(" · ") || "Sin horario"}</div>
      <div class="bar"><i data-w="${c.resumen.avance}"></i></div>
      <div class="row spread small"><span>${c.resumen.dictadas}/${c.resumen.total} clases dictadas</span>${margenHtml(c.resumen)}</div></a>`).join("")}</div>
    ${!cursos.length ? `<p class="muted">Todavía no tenés cursos. Creá el primero con su horario semanal.</p>` : ""}
    <div id="form-curso"></div>`;
  $("#nuevo").onclick = () => formCurso($("#form-curso"));
}

function formCurso(cont, c = null) {
  const horario = c ? structuredClone(c.horario) : [{ dia: 1, inicio: "08:00", fin: "09:20" }];
  const colores = ["#2563eb", "#16a34a", "#dc2626", "#9333ea", "#ea580c", "#0891b2", "#ca8a04", "#db2777"];
  cont.innerHTML = `<div class="card"><h2>${c ? "Editar curso" : "Nuevo curso"}</h2><form class="stack" id="fc">
    <div class="fields"><div><label>Curso / división</label><input name="nombre" required placeholder="3° A" value="${esc(c?.nombre)}"></div>
    <div><label>Materia</label><input name="materia" placeholder="Matemática" value="${esc(c?.materia)}"></div>
    <div><label>Color</label><select name="color">${colores.map((k, i) => `<option value="${k}" ${c?.color === k ? "selected" : ""}>${["Azul", "Verde", "Rojo", "Violeta", "Naranja", "Turquesa", "Mostaza", "Rosa"][i]}</option>`).join("")}</select></div></div>
    <div><label>Horario semanal</label><div id="hor"></div><button type="button" class="mini" id="addh">+ Agregar bloque</button></div>
    <div class="row"><button class="primary">Guardar</button><button type="button" id="cancel">Cancelar</button></div></form></div>`;
  const dibujar = () => {
    $("#hor", cont).innerHTML = horario.map((h, i) => `<div class="horario-row"><select data-i="${i}" data-k="dia">${[1, 2, 3, 4, 5, 6].map((d) => `<option value="${d}" ${h.dia === d ? "selected" : ""}>${DIAS[d]}</option>`).join("")}</select>
      <input type="time" data-i="${i}" data-k="inicio" value="${h.inicio}"><input type="time" data-i="${i}" data-k="fin" value="${h.fin}"><button type="button" class="mini danger" data-quitar="${i}">✕</button></div>`).join("");
    cont.querySelectorAll("[data-k]").forEach((el) => el.onchange = () => { horario[el.dataset.i][el.dataset.k] = el.dataset.k === "dia" ? Number(el.value) : el.value; });
    cont.querySelectorAll("[data-quitar]").forEach((b) => b.onclick = () => { horario.splice(Number(b.dataset.quitar), 1); dibujar(); });
  };
  dibujar();
  $("#addh", cont).onclick = () => { const u = horario[horario.length - 1]; horario.push({ dia: u ? Math.min(6, u.dia + 1) : 1, inicio: u?.inicio || "08:00", fin: u?.fin || "09:20" }); dibujar(); };
  $("#cancel", cont).onclick = () => (cont.innerHTML = "");
  $("#fc", cont).onsubmit = async (e) => {
    e.preventDefault();
    const d = { ...Object.fromEntries(new FormData(e.target)), horario };
    try {
      const r = c ? await put(`/api/cursos/${c.id}`, d) : await post("/api/cursos", d);
      toast("Curso guardado"); location.hash = `#/curso/${r.curso.id}`; router();
    } catch (err) { toast(err.message, true); }
  };
  cont.scrollIntoView({ behavior: "smooth" });
}

async function vistaCurso(id) {
  const d = await api("GET", `/api/cursos/${id}`);
  const { curso: c, unidades, clases, proyeccion: p, editable } = d;
  const r = p.resumen;
  const fechas = new Map();
  for (const a of p.asignaciones) { if (!fechas.has(a.claseId)) fechas.set(a.claseId, []); fechas.get(a.claseId).push(a.fecha); }
  const sinUbicar = new Set(p.sinUbicar);
  const sus = (await api("GET", "/api/suspensiones")).suspensiones.filter((s) => s.cursoId === c.id || !s.cursoId);
  const porUnidad = (u) => clases.filter((x) => x.unidadId === u.id).sort((a, b) => a.orden - b.orden);

  app.innerHTML = `<div class="row spread"><div><h1><span class="dot" data-c="${esc(c.color)}"></span> ${esc(c.nombre)}</h1>
      <div class="muted">${esc(c.materia || "")}${!editable ? ` · docente: ${esc(d.docente)} (solo lectura)` : ""}</div></div>
    <div class="row no-print">${editable ? `<button id="editar">Editar curso</button><button id="suspender">Suspender un día</button>` : ""}
      <button id="duplicar">Duplicar para otra división</button><a class="btn" href="/api/cursos/${c.id}/calendario.ics">Exportar a calendario</a>
      ${editable ? `<button class="danger" id="borrar">Borrar</button>` : ""}</div></div>
    <div id="form-curso"></div>
    <div class="card"><div class="kpis">
      <div class="kpi"><span class="small muted">Avance</span><b>${r.avance}%</b><div class="bar"><i data-w="${r.avance}"></i></div></div>
      <div class="kpi"><span class="small muted">Clases dictadas</span><b>${r.dictadas} / ${r.total}</b></div>
      <div class="kpi"><span class="small muted">Encuentros que quedan</span><b>${r.encuentrosRestantes}</b><span class="small">necesitás ${r.encuentrosNecesarios}</span></div>
      <div class="kpi"><span class="small muted">Terminás el programa</span><b>${fFecha(r.cierreEstimado)}</b><span class="small">fin de ciclo: ${fFecha(r.finCiclo)}</span></div>
    </div>
    ${!c.horario.length ? `<div class="alert warn">Cargá el horario del curso para que AulaPlan pueda ubicar las clases en el calendario.</div>` : ""}
    ${r.margen < 0 ? `<div class="alert bad">No alcanzan los encuentros: sobran ${-r.margen} encuentros de clases planificadas. Uní clases, acortá unidades o pedí un encuentro extra.</div>`
      : r.total && r.margen <= 2 ? `<div class="alert warn">Margen justo: quedan ${r.margen} encuentros libres para imprevistos.</div>`
      : r.total ? `<div class="alert ok">Vas bien: te sobran ${r.margen} encuentros para repasos o imprevistos.</div>` : ""}
    </div>
    ${unidades.map((u, ui) => `<div class="card"><div class="row spread"><div><h2>Unidad ${ui + 1}: ${esc(u.titulo)}</h2>
        ${r.cierreUnidad[u.id] ? `<span class="small muted">Cierre estimado: ${fFecha(r.cierreUnidad[u.id])}</span>` : ""}
        ${u.objetivos ? `<p class="small">${esc(u.objetivos)}</p>` : ""}</div>
      ${editable ? `<div class="row no-print"><button class="mini" data-u-mover="${u.id}" data-dir="arriba" ${ui === 0 ? "disabled" : ""}>↑</button><button class="mini" data-u-mover="${u.id}" data-dir="abajo" ${ui === unidades.length - 1 ? "disabled" : ""}>↓</button>
        <button class="mini" data-u-editar="${u.id}">Editar</button><button class="mini danger" data-u-borrar="${u.id}">Borrar</button></div>` : ""}</div>
      <ul class="lista">${porUnidad(u).map((x, xi, arr) => `<li>
        <span class="pill ${x.estado === "dictada" ? "ok" : sinUbicar.has(x.id) ? "bad" : ""}">${x.estado === "dictada" ? "Dictada" : sinUbicar.has(x.id) ? "No entra" : "Pendiente"}</span>
        <span class="grow"><a href="#/clase/${x.id}">${esc(x.titulo)}</a>${x.encuentros > 1 ? ` <span class="small muted">(${x.encuentros} encuentros)</span>` : ""}
          <div class="small muted">${(fechas.get(x.id) || []).map(fFecha).join(", ") || (sinUbicar.has(x.id) ? "No hay encuentros suficientes" : "")}</div></span>
        ${editable ? `<span class="row no-print"><button class="mini" data-c-mover="${x.id}" data-dir="arriba" ${xi === 0 ? "disabled" : ""}>↑</button><button class="mini" data-c-mover="${x.id}" data-dir="abajo" ${xi === arr.length - 1 ? "disabled" : ""}>↓</button></span>` : ""}</li>`).join("") || `<li class="muted">Sin clases todavía.</li>`}</ul>
      ${editable ? `<div class="row no-print"><button class="mini primary" data-nueva="${u.id}">+ Clase</button><button class="mini" data-secuencia="${u.id}" data-tema="${esc(u.titulo)}">Armar secuencia con el asistente</button><button class="mini" data-desde-banco="${u.id}">Traer del banco</button></div>` : ""}
    </div>`).join("")}
    ${editable ? `<button class="primary no-print" id="nueva-unidad">+ Nueva unidad</button>` : ""}
    ${sus.length ? `<h2>Días sin clase</h2><div class="card"><ul class="lista">${sus.sort((a, b) => a.fecha.localeCompare(b.fecha)).map((s) => `<li><span class="grow">${fFecha(s.fecha)} · ${esc(s.motivo)} ${s.cursoId ? "" : `<span class="pill">toda la escuela</span>`}</span>
      ${editable && s.cursoId ? `<button class="mini" data-sus-borrar="${s.id}">Quitar</button>` : ""}</li>`).join("")}</ul></div>` : ""}`;

  const recargar = () => router();
  const hacer = (fn, msg) => async (ev) => { try { await fn(ev); if (msg) toast(msg); recargar(); } catch (e) { if (e.message !== "Cancelado") toast(e.message, true); } };
  if (editable) {
    $("#editar").onclick = () => formCurso($("#form-curso"), c);
    $("#borrar").onclick = hacer(async () => { if (!(await confirmar("¿Borrar el curso?", "Se borran sus unidades y clases. No se puede deshacer."))) throw new Error("Cancelado"); await del(`/api/cursos/${c.id}`); location.hash = "#/cursos"; });
    $("#suspender").onclick = hacer(async () => {
      const v = await pedir({ titulo: "Suspender un día", texto: "Las clases de ese día y las siguientes se corren solas al próximo encuentro.", ok: "Suspender",
        campos: [{ name: "fecha", label: "Fecha", type: "date", value: yo.hoy, required: true }, { name: "motivo", label: "Motivo", value: "Acto escolar" }] });
      if (!v) throw new Error("Cancelado");
      await post("/api/suspensiones", { ...v, cursoId: c.id });
    }, "Listo: se replanificaron las clases");
    $("#nueva-unidad").onclick = hacer(async () => {
      const v = await pedir({ titulo: "Nueva unidad", campos: [{ name: "titulo", label: "Título", required: true }, { name: "objetivos", label: "Objetivos / expectativas de logro", type: "textarea" }] });
      if (!v) throw new Error("Cancelado");
      await post("/api/unidades", { cursoId: c.id, ...v });
    });
    app.querySelectorAll("[data-u-mover]").forEach((b) => b.onclick = hacer(() => post(`/api/unidades/${b.dataset.uMover}/mover`, { dir: b.dataset.dir })));
    app.querySelectorAll("[data-c-mover]").forEach((b) => b.onclick = hacer(() => post(`/api/clases/${b.dataset.cMover}/mover`, { dir: b.dataset.dir })));
    app.querySelectorAll("[data-u-editar]").forEach((b) => b.onclick = hacer(async () => {
      const u = unidades.find((x) => x.id === b.dataset.uEditar);
      const v = await pedir({ titulo: "Editar unidad", campos: [{ name: "titulo", label: "Título", value: u.titulo, required: true }, { name: "objetivos", label: "Objetivos", type: "textarea", value: u.objetivos }] });
      if (!v) throw new Error("Cancelado");
      await put(`/api/unidades/${u.id}`, v);
    }));
    app.querySelectorAll("[data-u-borrar]").forEach((b) => b.onclick = hacer(async () => {
      if (!(await confirmar("¿Borrar la unidad?", "Se borran también sus clases."))) throw new Error("Cancelado");
      await del(`/api/unidades/${b.dataset.uBorrar}`);
    }));
    app.querySelectorAll("[data-nueva]").forEach((b) => b.onclick = hacer(async () => {
      const v = await pedir({ titulo: "Nueva clase", campos: [{ name: "titulo", label: "Título o tema", required: true }] });
      if (!v) throw new Error("Cancelado");
      const r2 = await post("/api/clases", { unidadId: b.dataset.nueva, titulo: v.titulo });
      location.hash = `#/clase/${r2.clase.id}`;
    }));
    app.querySelectorAll("[data-secuencia]").forEach((b) => b.onclick = hacer(async () => {
      const v = await pedir({ titulo: "Armar secuencia", texto: "El asistente crea las clases de la unidad con una progresión: introducción, conceptos, práctica, aplicación, repaso y evaluación. Después completás cada una.",
        campos: [{ name: "tema", label: "Tema", value: b.dataset.tema, required: true }, { name: "clases", label: "Cantidad de clases", type: "number", value: 5, min: 2, max: 20 }], ok: "Crear clases" });
      if (!v) throw new Error("Cancelado");
      await post(`/api/unidades/${b.dataset.secuencia}/secuencia`, v);
    }, "Secuencia creada"));
    app.querySelectorAll("[data-desde-banco]").forEach((b) => b.onclick = hacer(async () => {
      const { plantillas } = await api("GET", "/api/plantillas");
      if (!plantillas.length) throw new Error("El banco de clases está vacío. Guardá una clase en el banco desde su página.");
      const v = await pedir({ titulo: "Traer del banco de clases", campos: [{ name: "id", label: "Clase", type: "select", options: plantillas.map((p) => ({ value: p.id, label: `${p.titulo} · ${p.materia || "sin materia"} (${p.autor || "?"})` })) }], ok: "Agregar" });
      if (!v) throw new Error("Cancelado");
      const p = plantillas.find((x) => x.id === v.id);
      const { id: _i, escuelaId: _e, autorId: _a, autor: _b, creado: _c, materia: _m, ...datos } = p;
      await post("/api/clases", { ...datos, unidadId: b.dataset.desdeBanco });
    }, "Clase agregada"));
    app.querySelectorAll("[data-sus-borrar]").forEach((b) => b.onclick = hacer(() => del(`/api/suspensiones/${b.dataset.susBorrar}`), "Día habilitado otra vez"));
  }
  $("#duplicar").onclick = hacer(async () => {
    const v = await pedir({ titulo: "Duplicar planificación", texto: "Se copia el curso con todas sus unidades y clases (como pendientes). Después podés cambiarle el horario.", campos: [{ name: "nombre", label: "Nombre del curso nuevo", value: c.nombre.replace(/[A-Z]$/, (l) => String.fromCharCode(l.charCodeAt(0) + 1)), required: true }], ok: "Duplicar" });
    if (!v) throw new Error("Cancelado");
    const r2 = await post(`/api/cursos/${c.id}/duplicar`, v);
    location.hash = `#/curso/${r2.curso.id}`;
  }, "Curso duplicado");
}

// ---------- clase (plan de lección) ----------
async function vistaClase(id) {
  const { clase: x } = await api("GET", `/api/clases/${id}`);
  const d = await api("GET", `/api/cursos/${x.cursoId}`);
  const editable = d.editable;
  const fechas = d.proyeccion.asignaciones.filter((a) => a.claseId === x.id);
  const unidad = d.unidades.find((u) => u.id === x.unidadId);
  const campos = [["objetivos", "Objetivos"], ["contenidos", "Contenidos"], ["inicio", "Inicio"], ["desarrollo", "Desarrollo"], ["cierre", "Cierre"], ["recursos", "Recursos y materiales"], ["evaluacion", "Evaluación"], ["notasDocente", "Notas para mí"]];
  const dis = editable ? "" : "disabled";
  app.innerHTML = `<p class="no-print"><a href="#/curso/${d.curso.id}">← ${esc(d.curso.nombre)}</a></p>
    <div class="row spread"><div><h1>${esc(x.titulo)}</h1><div class="muted">${esc(d.curso.nombre)} · ${esc(d.curso.materia || "")} · Unidad: ${esc(unidad?.titulo || "")}</div>
      <div class="small">${x.estado === "dictada" ? `<span class="pill ok">Dictada el ${fFecha(x.fechaDictada)}</span>` : fechas.length ? `Le toca: ${fechas.map((a) => `${fFecha(a.fecha)} ${a.inicio || ""}`).join(", ")}` : `<span class="pill bad">Sin encuentro disponible</span>`}</div></div>
      <div class="row no-print"><button id="imprimir">Imprimir</button>${editable ? `<button id="banco">Guardar en el banco</button>
        ${x.estado === "dictada" ? `<button id="pendiente">Volver a pendiente</button>` : `<button class="primary" data-dictada="${x.id}">Marcar dictada</button>`}<button class="danger" id="borrar">Borrar</button>` : ""}</div></div>
    ${x.registro ? `<div class="alert ok"><b>Registro de la clase:</b> ${esc(x.registro)}</div>` : ""}
    ${editable ? `<details class="card no-print" ${!x.desarrollo ? "open" : ""}><summary><b>Asistente de planificación</b> <span class="muted small">armá un borrador en segundos</span></summary>
      <div class="fields" id="asis"><div><label>Tema</label><input name="tema" value="${esc(x.tema || x.titulo)}"></div>
      ${x.etapa ? `<input type="hidden" name="etapa" value="${esc(x.etapa)}"><div><label>Etapa de la secuencia</label><input value="${esc(x.etapa)}" disabled></div>` : ""}
      <div><label>Duración (minutos)</label><input name="duracion" type="number" value="${x.duracion || duracionBloque(d.curso)}" min="20" max="480"></div>
      <div><label>Metodología</label><select name="metodologia">${metodologias.map((m) => `<option value="${m.id}" ${x.metodologia === m.id ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></div>
      <div><label>Recursos disponibles</label><input name="recursosDisponibles" placeholder="Netbooks, proyector…"></div>
      <div class="full"><button type="button" class="primary" id="generar">Generar borrador</button> <span class="small muted">Completa los campos vacíos; lo que ya escribiste no se pisa.</span></div></div></details>` : ""}
    <form class="card stack plan-print" id="fclase">
      <div class="fields"><div class="full"><label>Título</label><input name="titulo" value="${esc(x.titulo)}" required ${dis}></div>
      <div><label>Duración (min)</label><input name="duracion" type="number" value="${x.duracion || ""}" ${dis}></div>
      <div><label>Encuentros que ocupa</label><input name="encuentros" type="number" min="1" max="10" value="${x.encuentros || 1}" ${dis}></div>
      <div><label>Unidad</label><select name="unidadId" ${dis}>${d.unidades.map((u) => `<option value="${u.id}" ${u.id === x.unidadId ? "selected" : ""}>${esc(u.titulo)}</option>`).join("")}</select></div></div>
      ${campos.map(([k, t]) => `<div><label>${t}</label><textarea name="${k}" ${dis}>${esc(x[k])}</textarea></div>`).join("")}
      ${editable ? `<div class="row no-print"><button class="primary">Guardar</button><span class="small muted" id="estado-guardado"></span></div>` : ""}
      <input type="hidden" name="metodologia" value="${esc(x.metodologia || "")}">
    </form>`;
  $("#imprimir").onclick = () => print();
  if (!editable) return;
  const form = $("#fclase");
  let sucio = false;
  form.oninput = () => { sucio = true; $("#estado-guardado").textContent = "Cambios sin guardar"; };
  const guardar = async () => {
    const v = Object.fromEntries(new FormData(form));
    await put(`/api/clases/${x.id}`, v);
    sucio = false; $("#estado-guardado").textContent = "Guardado";
  };
  form.onsubmit = async (e) => { e.preventDefault(); try { await guardar(); toast("Clase guardada"); } catch (err) { toast(err.message, true); } };
  // Guardado automático cada 20 segundos si hay cambios.
  const auto = setInterval(() => { if (!document.body.contains(form)) return clearInterval(auto); if (sucio) guardar().catch(() => {}); }, 20000);
  $("#generar").onclick = async () => {
    const q = Object.fromEntries([...$("#asis").querySelectorAll("input[name],select[name]")].map((el) => [el.name, el.value]));
    try {
      const { borrador } = await post("/api/asistente/clase", q);
      for (const [k, v] of Object.entries(borrador)) {
        const el = form.elements[k];
        if (el && (!el.value || k === "metodologia" || k === "duracion") && k !== "titulo") el.value = v;
      }
      sucio = true; $("#estado-guardado").textContent = "Borrador listo: revisalo y guardá";
      toast("Borrador generado");
    } catch (e) { toast(e.message, true); }
  };
  $("#banco").onclick = async () => {
    try { if (sucio) await guardar(); await post("/api/plantillas", { claseId: x.id, materia: d.curso.materia }); toast("Guardada en el banco de clases de la escuela"); } catch (e) { toast(e.message, true); }
  };
  $("#borrar").onclick = async () => { if (await confirmar("¿Borrar la clase?", "")) { await del(`/api/clases/${x.id}`); location.hash = `#/curso/${d.curso.id}`; } };
  $("#pendiente")?.addEventListener("click", async () => { await post(`/api/clases/${x.id}/estado`, { estado: "pendiente" }); router(); });
  enlazarDictada();
}
function duracionBloque(c) {
  const h = c.horario[0];
  if (!h) return 80;
  const m = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
  return m(h.fin) - m(h.inicio);
}

// ---------- banco de clases ----------
async function vistaBanco() {
  const { plantillas } = await api("GET", "/api/plantillas");
  const materias = [...new Set(plantillas.map((p) => p.materia).filter(Boolean))].sort();
  app.innerHTML = `<h1>Banco de clases</h1><p class="muted">Clases que comparten los docentes de ${esc(yo.escuela.nombre)}. Para sumar una, abrí tu clase y tocá “Guardar en el banco”. Para usarla, entrá a un curso y tocá “Traer del banco”.</p>
    <div class="row"><input id="buscar" placeholder="Buscar por tema…"><select id="materia"><option value="">Todas las materias</option>${materias.map((m) => `<option>${esc(m)}</option>`).join("")}</select></div>
    <div class="grid" id="lista"></div>`;
  const dibujar = () => {
    const q = $("#buscar").value.toLowerCase(), mat = $("#materia").value;
    const lista = plantillas.filter((p) => (!mat || p.materia === mat) && (!q || (p.titulo + " " + (p.objetivos || "") + " " + (p.contenidos || "")).toLowerCase().includes(q)));
    $("#lista").innerHTML = lista.map((p) => `<div class="card"><h3>${esc(p.titulo)}</h3><div class="small muted">${esc(p.materia || "Sin materia")} · compartida por ${esc(p.autor || "?")}</div>
      ${p.objetivos ? `<p class="small">${esc(p.objetivos).replace(/\n/g, "<br>")}</p>` : ""}
      <details class="small"><summary>Ver plan</summary>${["inicio", "desarrollo", "cierre", "recursos", "evaluacion"].filter((k) => p[k]).map((k) => `<p><b>${k[0].toUpperCase() + k.slice(1)}:</b> ${esc(p[k])}</p>`).join("")}</details>
      ${p.autorId === yo.usuario.id || yo.usuario.rol === "directivo" ? `<button class="mini danger" data-borrar="${p.id}">Quitar del banco</button>` : ""}</div>`).join("") || `<p class="muted">No hay clases que coincidan.</p>`;
    app.querySelectorAll("[data-borrar]").forEach((b) => b.onclick = async () => { if (await confirmar("¿Quitar del banco?", "")) { await del(`/api/plantillas/${b.dataset.borrar}`); router(); } });
  };
  $("#buscar").oninput = dibujar; $("#materia").onchange = dibujar;
  dibujar();
}

// ---------- escuela ----------
async function vistaEscuela() {
  yo = await api("GET", "/api/yo");
  const e = yo.escuela, dir = yo.usuario.rol === "directivo";
  const { suspensiones } = await api("GET", "/api/suspensiones");
  const generales = suspensiones.filter((s) => !s.cursoId).sort((a, b) => a.fecha.localeCompare(b.fecha));
  const feriados = [...e.calendario.feriados];
  app.innerHTML = `<h1>${esc(e.nombre)}</h1>
    ${dir ? `<div class="card"><h2>Sumar docentes</h2><p>Compartí este código para que tus docentes creen su cuenta: <b class="pill">${esc(e.codigo)}</b> <button class="mini" id="regen">Generar otro</button></p></div>` : ""}
    <div class="card"><h2>Ciclo lectivo</h2><form id="fcal" class="stack">
      <div class="fields"><div><label>Inicio de clases</label><input type="date" name="inicio" value="${e.calendario.inicio}" ${dir ? "" : "disabled"}></div>
      <div><label>Fin de clases</label><input type="date" name="fin" value="${e.calendario.fin}" ${dir ? "" : "disabled"}></div></div>
      <label>Feriados y recesos</label><ul class="lista" id="fer"></ul>
      ${dir ? `<div class="row"><input type="date" id="fer-fecha"><input id="fer-motivo" placeholder="Motivo"><button type="button" id="fer-add">Agregar</button></div>
      <button class="primary">Guardar calendario</button>` : ""}</form></div>
    <div class="card"><h2>Días sin clase en toda la escuela</h2><p class="small muted">Jornadas institucionales, paros, actos. Todas las planificaciones se corren solas.</p>
      <ul class="lista">${generales.map((s) => `<li><span class="grow">${fFecha(s.fecha)} · ${esc(s.motivo)}</span>${dir ? `<button class="mini" data-sus="${s.id}">Quitar</button>` : ""}</li>`).join("") || `<li class="muted">Ninguno.</li>`}</ul>
      ${dir ? `<button id="sus-add">+ Agregar día sin clase</button>` : ""}</div>
    ${dir ? `<h2>Avance del equipo</h2><div id="equipo" class="grid"><p class="muted">Cargando…</p></div>` : ""}`;
  const dibujarFer = () => {
    $("#fer").innerHTML = feriados.map((f, i) => `<li><span class="grow">${fFecha(f.fecha)} · ${esc(f.motivo)}</span>${dir ? `<button type="button" class="mini" data-q="${i}">Quitar</button>` : ""}</li>`).join("") || `<li class="muted">Sin feriados cargados.</li>`;
    app.querySelectorAll("[data-q]").forEach((b) => b.onclick = () => { feriados.splice(Number(b.dataset.q), 1); dibujarFer(); });
  };
  dibujarFer();
  if (!dir) return;
  $("#fer-add").onclick = () => { const f = $("#fer-fecha").value; if (!f) return; feriados.push({ fecha: f, motivo: $("#fer-motivo").value || "Feriado" }); feriados.sort((a, b) => a.fecha.localeCompare(b.fecha)); dibujarFer(); };
  $("#fcal").onsubmit = async (ev) => {
    ev.preventDefault();
    const v = Object.fromEntries(new FormData(ev.target));
    try { await put("/api/escuela", { calendario: { inicio: v.inicio, fin: v.fin, feriados } }); toast("Calendario guardado: las planificaciones se recalcularon"); } catch (err) { toast(err.message, true); }
  };
  $("#regen").onclick = async () => { await put("/api/escuela", { nuevoCodigo: true }); router(); };
  $("#sus-add").onclick = async () => {
    const v = await pedir({ titulo: "Día sin clase para toda la escuela", campos: [{ name: "fecha", label: "Fecha", type: "date", value: yo.hoy, required: true }, { name: "motivo", label: "Motivo", value: "Jornada institucional" }], ok: "Agregar" });
    if (!v) return;
    try { await post("/api/suspensiones", v); router(); } catch (err) { toast(err.message, true); }
  };
  app.querySelectorAll("[data-sus]").forEach((b) => b.onclick = async () => { await del(`/api/suspensiones/${b.dataset.sus}`); router(); });
  const { docentes } = await api("GET", "/api/equipo");
  $("#equipo").innerHTML = docentes.map((dc) => `<div class="card"><h3>${esc(dc.nombre)} ${dc.rol === "directivo" ? `<span class="pill">directivo</span>` : ""}</h3>
    <ul class="lista">${dc.cursos.map((c) => `<li><span class="grow"><a href="#/curso/${c.id}">${esc(c.nombre)}</a> <span class="small muted">${esc(c.materia || "")}</span>
      <div class="bar"><i data-w="${c.avance}"></i></div></span>${margenHtml(c)}</li>`).join("") || `<li class="muted small">Sin cursos todavía.</li>`}</ul></div>`).join("");
  pintar();
}

router();
