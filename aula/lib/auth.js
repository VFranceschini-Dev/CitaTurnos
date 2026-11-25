// Cuentas y sesiones. Contraseñas con scrypt; la sesión es un token al azar en una cookie
// HttpOnly y en la base se guarda solo su hash, así un respaldo filtrado no sirve para entrar.
import { scryptSync, randomBytes, timingSafeEqual, createHash } from "node:crypto";

const DURACION_SESION = 30 * 86400000; // 30 días
export const COOKIE = "aula_sesion";

export function hashPassword(pass) {
  const salt = randomBytes(16);
  const h = scryptSync(String(pass), salt, 32);
  return "scrypt$" + salt.toString("base64") + "$" + h.toString("base64");
}

export function checkPassword(pass, guardado) {
  const [tipo, salt, h] = String(guardado || "").split("$");
  if (tipo !== "scrypt" || !salt || !h) return false;
  const esperado = Buffer.from(h, "base64");
  const calc = scryptSync(String(pass), Buffer.from(salt, "base64"), esperado.length);
  return timingSafeEqual(calc, esperado);
}

const sha = (t) => createHash("sha256").update(t).digest("base64url");

export function crearSesion(db, usuarioId, ahora = Date.now()) {
  const token = randomBytes(32).toString("base64url");
  db.sesiones = db.sesiones.filter((s) => s.vence > ahora); // limpieza de vencidas
  db.sesiones.push({ hash: sha(token), usuarioId, vence: ahora + DURACION_SESION });
  return token;
}

export function cerrarSesion(db, token) {
  const h = sha(String(token || ""));
  db.sesiones = db.sesiones.filter((s) => s.hash !== h);
}

export function usuarioDeToken(estado, token, ahora = Date.now()) {
  if (!token) return null;
  const h = sha(String(token));
  const s = estado.sesiones.find((x) => x.hash === h && x.vence > ahora);
  return s ? estado.usuarios.find((u) => u.id === s.usuarioId) || null : null;
}

export function leerCookie(req, nombre = COOKIE) {
  for (const parte of String(req.headers.cookie || "").split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === nombre) return decodeURIComponent(v.join("="));
  }
  return null;
}

export function cookieSesion(token, segura) {
  const base = `${COOKIE}=${token ? encodeURIComponent(token) : ""}; Path=/; HttpOnly; SameSite=Lax`;
  return base + (segura ? "; Secure" : "") + (token ? `; Max-Age=${DURACION_SESION / 1000}` : "; Max-Age=0");
}

/** Datos del usuario que se pueden mandar al navegador. */
export const publico = (u) => u && { id: u.id, nombre: u.nombre, email: u.email, rol: u.rol, escuelaId: u.escuelaId };
