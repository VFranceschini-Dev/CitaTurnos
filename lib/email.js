// Envío de mails por SMTP (pensado para Gmail con una "contraseña de aplicación"), sin dependencias externas.
// Cada mail de turno lleva una invitación de calendario (.ics): Gmail muestra "Agregar al calendario"
// y el turno queda en el Google Calendar del cliente, con sus avisos.
import { connect } from "node:tls";
import { randomBytes } from "node:crypto";

export function emailEnabled() {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

/** Devuelve el mail en minúsculas si parece válido, o null. */
export function normalizeEmail(raw) {
  const e = String(raw || "").trim().toLowerCase().slice(0, 100);
  return /^[^\s@<>()",;:]+@[^\s@<>()",;:]+\.[a-z]{2,}$/.test(e) ? e : null;
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");
const wrap = (s) => s.replace(/.{1,76}/g, "$&\r\n");
const encodeWord = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : "=?UTF-8?B?" + b64(s) + "?=");

/** Conversación SMTP mínima: TLS directo (puerto 465), EHLO, AUTH PLAIN, MAIL, RCPT, DATA. */
function smtp(from, to, data) {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT) || 465;
  return new Promise((resolve, reject) => {
    const sock = connect({ host, port, servername: host });
    sock.setTimeout(20000, () => sock.destroy(new Error("SMTP: tiempo de espera agotado")));
    let buf = "", lines = [], waiting = null;
    const steps = [
      [null, 220],
      ["EHLO citabot", 250],
      ["AUTH PLAIN " + b64("\0" + process.env.SMTP_USER + "\0" + process.env.SMTP_PASS), 235],
      ["MAIL FROM:<" + from + ">", 250],
      ["RCPT TO:<" + to + ">", 250],
      ["DATA", 354],
      [data + "\r\n.", 250],
      ["QUIT", 221],
    ];
    let i = 0;
    const next = () => {
      if (i >= steps.length) { sock.end(); return resolve(); }
      const [cmd, want] = steps[i++];
      waiting = want;
      if (cmd != null) sock.write(cmd + "\r\n");
    };
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).replace(/\r$/, "");
        buf = buf.slice(nl + 1);
        lines.push(line);
        if (/^\d{3} /.test(line) || /^\d{3}$/.test(line)) {
          const code = Number(line.slice(0, 3));
          const text = lines.join(" | ");
          lines = [];
          if (code !== waiting) {
            const e = new Error("SMTP " + code + ": " + text.slice(0, 200));
            e.permanent = code >= 500 && code !== 535; // 535 = credenciales: se arregla en la configuración, se reintenta
            if (code === 535) e.message = "Gmail rechazó el usuario o la contraseña de aplicación (SMTP_USER / SMTP_PASS)";
            sock.destroy();
            return reject(e);
          }
          if (waiting === 221) { sock.end(); return resolve(); }
          next();
        }
      }
    });
    sock.on("error", reject);
    sock.on("close", () => { if (i < steps.length) reject(new Error("SMTP: la conexión se cerró antes de terminar")); });
    next();
  });
}

/**
 * Manda un mail de texto, con una invitación de calendario opcional.
 * { to, subject, text, ics, icsMethod: "REQUEST" | "CANCEL" }
 */
export async function sendMail({ to, subject, text, ics, icsMethod = "REQUEST", fromName }) {
  if (!emailEnabled()) throw new Error("El envío de mails no está configurado");
  const from = process.env.SMTP_FROM || process.env.SMTP_USER;
  const boundary = "cb-" + randomBytes(8).toString("hex");
  const domain = from.split("@")[1] || "citabot";
  const headers = [
    "From: " + (fromName ? encodeWord(fromName.replace(/["\r\n]/g, "")) + " " : "") + "<" + from + ">",
    "To: <" + to + ">",
    "Subject: " + encodeWord(subject.replace(/[\r\n]/g, " ")),
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "Message-ID: <" + randomBytes(12).toString("hex") + "@" + domain + ">",
    "MIME-Version: 1.0",
  ];
  let body;
  if (ics) {
    headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
    body = [
      "--" + boundary,
      "Content-Type: multipart/alternative; boundary=\"" + boundary + "-alt\"",
      "",
      "--" + boundary + "-alt",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      wrap(b64(text)),
      "--" + boundary + "-alt",
      `Content-Type: text/calendar; charset=UTF-8; method=${icsMethod}`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap(b64(ics)),
      "--" + boundary + "-alt--",
      "--" + boundary,
      `Content-Type: application/ics; name="turno.ics"`,
      `Content-Disposition: attachment; filename="turno.ics"`,
      "Content-Transfer-Encoding: base64",
      "",
      wrap(b64(ics)),
      "--" + boundary + "--",
    ].join("\r\n");
  } else {
    headers.push("Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64");
    body = wrap(b64(text));
  }
  await smtp(from, to, headers.join("\r\n") + "\r\n\r\n" + body);
}

// ---------- Invitación de calendario (iCalendar) ----------
const icsText = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Corta las líneas a 75 bytes como pide el formato. */
function fold(line) {
  const out = []; let cur = "";
  for (const ch of line) {
    if (Buffer.byteLength(cur + ch) > 74) { out.push(cur); cur = " " + ch; } else cur += ch;
  }
  out.push(cur);
  return out.join("\r\n");
}

/**
 * Arma el .ics de un turno. method "REQUEST" lo agrega al calendario del cliente; "CANCEL" lo saca.
 * uid tiene que ser el mismo en las dos para que el calendario sepa que es el mismo turno.
 */
export function turnoIcs({ uid, start, end, summary, description, location, organizerName, attendee, method = "REQUEST", sequence = 0, alarmMinutes = 0 }) {
  const org = process.env.SMTP_FROM || process.env.SMTP_USER;
  const lines = [
    "BEGIN:VCALENDAR",
    "PRODID:-//VLF Soluciones IT//CitaBot//ES",
    "VERSION:2.0",
    "CALSCALE:GREGORIAN",
    "METHOD:" + method,
    "BEGIN:VEVENT",
    "UID:" + uid,
    "DTSTAMP:" + icsDate(new Date()),
    "DTSTART:" + icsDate(start),
    "DTEND:" + icsDate(end),
    "SEQUENCE:" + sequence,
    "STATUS:" + (method === "CANCEL" ? "CANCELLED" : "CONFIRMED"),
    "SUMMARY:" + icsText(summary),
    description && "DESCRIPTION:" + icsText(description),
    location && "LOCATION:" + icsText(location),
    "ORGANIZER;CN=\"" + String(organizerName || org).replace(/["\r\n]/g, "") + "\":mailto:" + org,
    "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;RSVP=FALSE:mailto:" + attendee,
    alarmMinutes > 0 && method !== "CANCEL" && "BEGIN:VALARM",
    alarmMinutes > 0 && method !== "CANCEL" && "ACTION:DISPLAY",
    alarmMinutes > 0 && method !== "CANCEL" && "DESCRIPTION:" + icsText(summary),
    alarmMinutes > 0 && method !== "CANCEL" && "TRIGGER:-PT" + alarmMinutes + "M",
    alarmMinutes > 0 && method !== "CANCEL" && "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].filter(Boolean);
  return lines.map(fold).join("\r\n") + "\r\n";
}
