import { isAdminSession } from "@/lib/server/admin";
import { AdminLogin } from "@/components/admin/admin-login";
import { InboxView } from "@/components/admin/inbox-view";

export const dynamic = "force-dynamic";

export default async function MensajesPage() {
  if (!(await isAdminSession())) return <AdminLogin />;
  return <InboxView />;
}
