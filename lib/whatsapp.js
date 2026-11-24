// Envío de recordatorios por la API de WhatsApp de Meta (WhatsApp Cloud API).
// Los mensajes que inicia el negocio tienen que usar una plantilla aprobada por Meta.

export function whatsappEnabled() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID && process.env.WHATSAPP_TEMPLATE);
}

/**
 * Normaliza un celular al formato internacional sin "+" que pide WhatsApp.
 * Argentina: acepta "351 15 123-4567", "0351 1234567", "+54 9 351 123 4567", etc. y devuelve "5493511234567".
 * Devuelve null si no parece un celular válido.
 */
export function normalizePhone(raw, countryCode = process.env.DEFAULT_COUNTRY_CODE || "54") {
  const text = String(raw || "").trim();
  let d = text.replace(/\D/g, "");
  if (!d) return null;
  if (countryCode === "54") {
    if (d.startsWith("00")) d = d.slice(2);
    if (d.startsWith("54")) {
      d = d.slice(2);
      if (d.startsWith("9")) d = d.slice(1);
    } else if (text.startsWith("+")) {
      return d.length >= 8 && d.length <= 15 ? d : null; // otro país
    }
    if (d.startsWith("0")) d = d.slice(1);
    if (d.length === 12) {
      for (const k of [2, 3, 4]) if (d.slice(k, k + 2) === "15") { d = d.slice(0, k) + d.slice(k + 2); break; }
    }
    return d.length === 10 ? "549" + d : null;
  }
  if (text.startsWith("+") || d.startsWith(countryCode)) return d.length >= 8 && d.length <= 15 ? d : null;
  d = d.replace(/^0+/, "");
  const full = countryCode + d;
  return full.length >= 8 && full.length <= 15 ? full : null;
}

/** Envía la plantilla de recordatorio. params = textos para {{1}}, {{2}}, ... en orden. */
export async function sendTemplate(to, params) {
  const version = process.env.WHATSAPP_API_VERSION || "v23.0";
  const base = process.env.WHATSAPP_API_BASE || "https://graph.facebook.com";
  const r = await fetch(`${base}/${version}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID)}/messages`, {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.WHATSAPP_TOKEN, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to,
      type: "template",
      template: {
        name: process.env.WHATSAPP_TEMPLATE,
        language: { code: process.env.WHATSAPP_TEMPLATE_LANG || "es_AR" },
        components: [{ type: "body", parameters: params.map((t) => ({ type: "text", text: String(t).replace(/\s+/g, " ").slice(0, 200) || "-" })) }],
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  const d = await r.json().catch(() => null);
  if (!r.ok) {
    const e = new Error("WhatsApp " + r.status + ": " + ((d && d.error && d.error.message) || "error"));
    e.status = r.status;
    e.permanent = r.status >= 400 && r.status < 500 && r.status !== 429;
    throw e;
  }
  return (d && d.messages && d.messages[0] && d.messages[0].id) || null;
}
