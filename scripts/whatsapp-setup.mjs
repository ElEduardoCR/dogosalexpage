// Deja listo el número de WhatsApp en la Cloud API de Meta.
// Uso:  node --env-file=.env.local scripts/whatsapp-setup.mjs [--register]
//  - Muestra el estado del número.
//  - --register: registra el número en la Cloud API con WHATSAPP_REGISTRATION_PIN (6 dígitos que tú eliges).
//  - Suscribe la app a la cuenta de WhatsApp (WHATSAPP_WABA_ID) para que lleguen los mensajes al webhook.
const V = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
const G = `https://graph.facebook.com/${V}`;
const { WHATSAPP_TOKEN: T, WHATSAPP_PHONE_NUMBER_ID: PN, WHATSAPP_WABA_ID: WABA, WHATSAPP_REGISTRATION_PIN: PIN } = process.env;

if (!T || !PN || !WABA) {
  console.error("Faltan WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID o WHATSAPP_WABA_ID en .env.local");
  process.exit(1);
}
const call = async (method, path, body) => {
  const r = await fetch(`${G}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${T}`, "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, j };
};

const info = await call("GET", `${PN}?fields=display_phone_number,verified_name,code_verification_status,quality_rating,platform_type,status`);
console.log("Número:", info.ok ? info.j : info.j.error?.message ?? info.status);

if (process.argv.includes("--register")) {
  if (!/^\d{6}$/.test(PIN ?? "")) {
    console.error("Pon WHATSAPP_REGISTRATION_PIN=6 dígitos en .env.local");
    process.exit(1);
  }
  const reg = await call("POST", `${PN}/register`, { messaging_product: "whatsapp", pin: PIN });
  console.log("Registro:", reg.ok ? "✅ registrado" : reg.j.error?.message ?? reg.status);
}

const sub = await call("POST", `${WABA}/subscribed_apps`);
console.log("Suscripción del webhook:", sub.ok ? "✅ suscrito" : sub.j.error?.message ?? sub.status);
const list = await call("GET", `${WABA}/subscribed_apps`);
console.log("Apps suscritas:", list.ok ? (list.j.data ?? []).map((a) => a.whatsapp_business_api_data?.name ?? a.name ?? "app").join(", ") : list.status);
