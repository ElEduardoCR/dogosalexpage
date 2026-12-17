import { cookieBase, ok } from "@/lib/server/http";
import { ADMIN_COOKIE } from "@/lib/server/security";

export async function POST() {
  const res = ok({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { ...cookieBase, maxAge: 0 });
  return res;
}
