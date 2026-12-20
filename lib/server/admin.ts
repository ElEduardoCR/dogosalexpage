import "server-only";
import { cookies } from "next/headers";
import { ADMIN_COOKIE, verifyToken } from "./security";

export async function isAdminSession(): Promise<boolean> {
  const jar = await cookies();
  const t = verifyToken<{ r: string }>("admin", jar.get(ADMIN_COOKIE)?.value);
  return t?.r === "admin";
}
