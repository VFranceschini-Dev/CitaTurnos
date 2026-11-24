// Sesión del panel del dueño: contraseña única (PANEL_PASSWORD) y una cookie firmada.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const COOKIE = "citabot_panel";
const HOURS = 12;

export const panelEnabled = () => Boolean(process.env.PANEL_PASSWORD);

function key() {
  // Si no se define PANEL_SECRET, se deriva de la contraseña: cambiarla cierra todas las sesiones.
  return process.env.PANEL_SECRET || createHash("sha256").update("citabot-panel:" + process.env.PANEL_PASSWORD).digest("hex");
}
const sign = (payload) => createHmac("sha256", key()).update(payload).digest("base64url");

export function checkPassword(given) {
  const a = createHash("sha256").update(String(given || "")).digest();
  const b = createHash("sha256").update(String(process.env.PANEL_PASSWORD || "")).digest();
  return panelEnabled() && timingSafeEqual(a, b);
}

function isHttps(req) {
  const trustProxy = process.env.VERCEL || Number(process.env.TRUST_PROXY) > 0;
  return Boolean((req.socket && req.socket.encrypted) || (trustProxy && String(req.headers["x-forwarded-proto"] || "").startsWith("https")));
}

export function sessionCookie(req) {
  const exp = Date.now() + HOURS * 3600000;
  const payload = String(exp);
  const value = Buffer.from(payload).toString("base64url") + "." + sign(payload);
  return `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${HOURS * 3600}${isHttps(req) ? "; Secure" : ""}`;
}
export function clearCookie(req) {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${isHttps(req) ? "; Secure" : ""}`;
}

export function hasSession(req) {
  if (!panelEnabled()) return false;
  const raw = String(req.headers.cookie || "").split(/;\s*/).find((c) => c.startsWith(COOKIE + "="));
  if (!raw) return false;
  const [p64, sig] = raw.slice(COOKIE.length + 1).split(".");
  if (!p64 || !sig) return false;
  const payload = Buffer.from(p64, "base64url").toString();
  const good = Buffer.from(sign(payload));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) return false;
  return Number(payload) > Date.now();
}
