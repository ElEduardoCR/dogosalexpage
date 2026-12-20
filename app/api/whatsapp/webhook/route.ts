import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handleInboundMessage } from "@/lib/server/wa-verify";
import { verifyWaSignature } from "@/lib/server/whatsapp";
import { safeEqual } from "@/lib/server/security";

export const runtime = "nodejs";

/** Meta valida la URL del webhook con un GET (hub.challenge). */
export function GET(req: NextRequest) {
  const p = new URL(req.url).searchParams;
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  if (expected && p.get("hub.mode") === "subscribe" && safeEqual(p.get("hub.verify_token") ?? "", expected)) {
    return new NextResponse(p.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new NextResponse("forbidden", { status: 403 });
}

interface WaWebhook {
  entry?: {
    changes?: {
      field?: string;
      value?: {
        contacts?: { wa_id?: string; user_id?: string; profile?: { name?: string } }[];
        messages?: {
          id?: string;
          from?: string;
          from_user_id?: string;
          type?: string;
          text?: { body?: string };
          contacts?: { phones?: { phone?: string; wa_id?: string }[] }[];
          button?: { text?: string };
          interactive?: { button_reply?: { title?: string } };
        }[];
      };
    }[];
  }[];
}

/** Mensajes entrantes. 200 si se procesaron; 500 si algo falló para que Meta reintente
 *  (los mensajes ya procesados se saltan por su id). */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyWaSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new NextResponse("bad signature", { status: 401 });
  }
  let body: WaWebhook;
  try {
    body = JSON.parse(raw);
  } catch {
    return new NextResponse(null, { status: 200 });
  }
  let failed = false;
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const v = change.value ?? {};
      for (const m of v.messages ?? []) {
        const waId = m.from ?? null;
        const userId = m.from_user_id ?? null;
        if (!waId && !userId) continue;
        const contact =
          (v.contacts ?? []).find((c) => (waId && c.wa_id === waId) || (userId && c.user_id === userId)) ??
          v.contacts?.[0];
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        try {
          await handleInboundMessage({
            messageId: m.id ?? null,
            waId,
            userId: userId ?? contact?.user_id ?? null,
            profileName: contact?.profile?.name ?? null,
            text,
            // Contacto compartido (respuesta al botón "compartir mi número")
            sharedPhones: (m.contacts ?? []).flatMap((c) => (c.phones ?? []).map((p) => p.wa_id ?? p.phone ?? "")).filter(Boolean),
          });
        } catch (e) {
          failed = true;
          console.error("WhatsApp inbound error", e);
        }
      }
    }
  }
  return new NextResponse(null, { status: failed ? 500 : 200 });
}
