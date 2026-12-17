import type { NextRequest } from "next/server";
import { createWebOrder } from "@/lib/server/orders";
import { fail, handleError, ok, readJson, verifiedPhoneFrom } from "@/lib/server/http";
import type { CreateOrderInput } from "@/lib/types";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await readJson<CreateOrderInput>(req);
    if (!body) return fail("Solicitud inválida.");
    const r = await createWebOrder(body, verifiedPhoneFrom(req));
    return ok(r, { status: 201 });
  } catch (e) {
    return handleError(e);
  }
}
