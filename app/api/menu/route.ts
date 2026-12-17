import { getWebMenu } from "@/lib/server/menu";
import { handleError, ok } from "@/lib/server/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Menú vivo del sistema (precios, disponibilidad, agotados, abierto/cerrado). */
export async function GET() {
  try {
    return ok(await getWebMenu());
  } catch (e) {
    return handleError(e);
  }
}
