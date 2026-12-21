import "server-only";
import { smsProvider } from "./sms";

export function verifyMethod(): "sms" | "unavailable" {
  return smsProvider() ? "sms" : "unavailable";
}
