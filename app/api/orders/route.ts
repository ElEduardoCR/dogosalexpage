import type { NextRequest } from "next/server";
import { createWebOrder } from "@/lib/server/orders";
import { notifyLater } from "@/lib/server/notify";
import { cookieBase, fail, handleError, ok, readJson, verifiedPhoneFrom } from "@/lib/server/http";
import { KNOWN_DEVICE_COOKIE, KNOWN_DEVICE_TTL, signToken } from "@/lib/server/security";
import { normalizePhone } from "@/lib/pricing";
import type { CreateOrderInput } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<CreateOrderInput>(req);
    if (!body) return fail("Solicitud inválida.");
    const verified = verifiedPhoneFrom(req);
    const { id, duplicate, savedAddress, ...r } = await createWebOrder(body, verified);
    if (!r.requiresPayment && !duplicate) notifyLater(id, "received");
    const res = ok(r, { status: duplicate ? 200 : 201 });
    const phone = normalizePhone(body.phone ?? "");
    if (savedAddress && verified && phone === verified) {
      res.cookies.set(KNOWN_DEVICE_COOKIE, signToken("known", { p: phone, h: savedAddress }, KNOWN_DEVICE_TTL), {
        ...cookieBase,
        maxAge: KNOWN_DEVICE_TTL,
      });
    }
    return res;
  } catch (e) {
    return handleError(e);
  }
}
