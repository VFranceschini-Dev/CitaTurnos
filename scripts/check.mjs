// Chequeos de configuración. Uso:
//   node scripts/check.mjs calendar              -> lee los próximos 7 días del calendario
//   node scripts/check.mjs whatsapp 3511234567   -> manda la plantilla de prueba a ese celular
//   node scripts/check.mjs email vos@gmail.com   -> manda un mail de prueba con invitación de calendario
//   node scripts/check.mjs reminders             -> corre una revisión de recordatorios ahora
// En Docker: docker compose exec citabot node scripts/check.mjs calendar
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
if (existsSync(join(root, ".env"))) {
  for (const line of readFileSync(join(root, ".env"), "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith("#") && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
const { calendarEnabled, busyBlocks } = await import("../lib/agenda.js");
const { whatsappEnabled, normalizePhone, sendTemplate } = await import("../lib/whatsapp.js");
const { runReminders } = await import("../lib/reminders.js");
const { localParts, nextDay, dayLabel, hm } = await import("../lib/tz.js");

const [cmd, arg] = process.argv.slice(2);
try {
  if (cmd === "calendar") {
    if (!calendarEnabled()) throw new Error("No hay agenda: en Vercel falta Redis (UPSTASH_REDIS_REST_URL/TOKEN) o Google Calendar");
    const from = localParts(new Date()).day;
    let to = from; for (let i = 0; i < 6; i++) to = nextDay(to);
    const blocks = await busyBlocks(from, to);
    console.log(`Conexión OK. ${blocks.length} bloques ocupados entre ${from} y ${to}:`);
    for (const b of blocks) console.log(`- ${dayLabel(b.day)} ${hm(b.start)} (${b.dur} min) ${b.staff ? "[" + b.staff + "]" : "[todo el equipo]"}${b.cita ? " · reservado por el asistente" : ""}`);
  } else if (cmd === "whatsapp") {
    if (!whatsappEnabled()) throw new Error("Falta WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID o WHATSAPP_TEMPLATE");
    const to = normalizePhone(arg);
    if (!to) throw new Error("Pasá un celular válido, por ejemplo: node scripts/check.mjs whatsapp 3511234567");
    const id = await sendTemplate(to, ["Prueba", process.env.BUSINESS_NAME || "la peluquería", "mañana", "10:00", "Corte"]);
    console.log("Mensaje enviado a", to, "id", id);
  } else if (cmd === "email") {
    const { emailEnabled, normalizeEmail } = await import("../lib/email.js");
    const { mailConfirmacion } = await import("../lib/mail-turnos.js");
    const { loadConfig } = await import("../lib/negocio.js");
    if (!emailEnabled()) throw new Error("Falta SMTP_USER o SMTP_PASS");
    const to = normalizeEmail(arg);
    if (!to) throw new Error("Pasá un mail válido, por ejemplo: node scripts/check.mjs email vos@gmail.com");
    const start = new Date(Date.now() + 86400000); start.setMinutes(0, 0, 0);
    await mailConfirmacion(loadConfig(), { eventId: "prueba" + Date.now(), email: to, cliente: "Prueba", servicio: "Turno de prueba", profesional: "", start, end: new Date(start.getTime() + 3600000), codigo: "CB-PRUEBA" });
    console.log("Mail de prueba enviado a", to, "(revisá también la carpeta de spam)");
  } else if (cmd === "reminders") {
    console.log(await runReminders());
  } else {
    console.log("Uso: node scripts/check.mjs calendar | whatsapp <celular> | email <mail> | reminders");
  }
} catch (e) {
  console.error("Error:", e.message);
  process.exitCode = 1;
}
