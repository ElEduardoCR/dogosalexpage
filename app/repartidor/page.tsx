import { isAdminSession } from "@/lib/server/admin";
import { AdminLogin } from "@/components/admin/admin-login";
import { DeliveryBoard } from "@/components/admin/delivery-board";

export const dynamic = "force-dynamic";

export default async function RepartidorPage() {
  if (!(await isAdminSession())) return <AdminLogin />;
  return <DeliveryBoard />;
}
