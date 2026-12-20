import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { handleInboundMessage } from "@/lib/server/wa-verify";
import { recordInbound, recordStatus, type RawWaMessage } from "@/lib/server/inbox";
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
        metadata?: { phone_number_id?: string };
        contacts?: { wa_id?: string; user_id?: string; profile?: { name?: string } }[];
        messages?: RawWaMessage[];
        statuses?: Parameters<typeof recordStatus>[0][];
      };
    }[];
  }[];
}

/** Mensajes entrantes y estados de entrega. 200 si se procesaron; 500 si algo falló
 *  para que Meta reintente (lo ya procesado se salta por su id). */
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
      // La app de Meta puede tener otros números (p. ej. el de prueba): sólo el nuestro
      const ours = process.env.WHATSAPP_PHONE_NUMBER_ID;
      if (ours && v.metadata?.phone_number_id && v.metadata.phone_number_id !== ours) continue;
      for (const m of v.messages ?? []) {
        const waId = m.from ?? null;
        const userId = m.from_user_id ?? null;
        if (!waId && !userId) continue;
        const matched = (v.contacts ?? []).find((c) => (waId && c.wa_id === waId) || (userId && c.user_id === userId));
        // Sin coincidencia exacta sólo confiamos en el contacto si es el único del lote
        const contact = matched ?? (v.contacts?.length === 1 ? v.contacts[0] : undefined);
        const profileName = contact?.profile?.name ?? null;
        const msg = { ...m, from_user_id: userId ?? matched?.user_id };
        // 1) Bandeja del back office (todo lo que escriben los clientes)
        try {
          await recordInbound(msg, profileName);
        } catch (e) {
          failed = true;
          console.error("WhatsApp inbox error", e);
        }
        // 2) Confirmación de celular para pedidos
        const text = m.text?.body ?? m.button?.text ?? m.interactive?.button_reply?.title ?? "";
        try {
          await handleInboundMessage({ messageId: m.id ?? null, waId, userId: msg.from_user_id ?? null, profileName, text });
        } catch (e) {
          failed = true;
          console.error("WhatsApp inbound error", e);
        }
      }
      for (const st of v.statuses ?? []) {
        try {
          await recordStatus(st);
        } catch (e) {
          console.error("WhatsApp status error", e); // un estado perdido no amerita reintentos
        }
      }
    }
  }
  return new NextResponse(null, { status: failed ? 500 : 200 });
}
