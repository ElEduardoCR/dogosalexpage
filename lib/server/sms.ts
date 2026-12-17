import "server-only";

/**
 * Envío de SMS. Proveedor: Twilio (API REST, sin SDK).
 *   TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN y
 *   TWILIO_MESSAGING_SERVICE_SID  (recomendado)  o  TWILIO_FROM (+1...)
 * Sin credenciales (desarrollo) el mensaje se imprime en la consola.
 */
export function smsConfigured(): boolean {
  return Boolean(
    process.env.TWILIO_ACCOUNT_SID &&
      process.env.TWILIO_AUTH_TOKEN &&
      (process.env.TWILIO_MESSAGING_SERVICE_SID || process.env.TWILIO_FROM),
  );
}

export async function sendSms(phone10: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const to = `+52${phone10}`;
  if (!smsConfigured()) {
    if (process.env.NODE_ENV === "production") {
      return { ok: false, error: "SMS no configurado" };
    }
    console.log(`📱 [SMS DEV] a ${to}: ${body}`);
    return { ok: true };
  }
  const sid = process.env.TWILIO_ACCOUNT_SID!;
  const auth = Buffer.from(`${sid}:${process.env.TWILIO_AUTH_TOKEN}`).toString("base64");
  const params = new URLSearchParams({ To: to, Body: body });
  if (process.env.TWILIO_MESSAGING_SERVICE_SID) {
    params.set("MessagingServiceSid", process.env.TWILIO_MESSAGING_SERVICE_SID);
  } else {
    params.set("From", process.env.TWILIO_FROM!);
  }
  try {
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params,
    });
    if (!res.ok) {
      const txt = await res.text();
      console.error("Twilio error", res.status, txt);
      return { ok: false, error: "No se pudo enviar el SMS" };
    }
    return { ok: true };
  } catch (e) {
    console.error("Twilio fetch error", e);
    return { ok: false, error: "No se pudo enviar el SMS" };
  }
}
