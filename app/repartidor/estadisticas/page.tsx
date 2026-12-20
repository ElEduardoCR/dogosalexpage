import { isAdminSession } from "@/lib/server/admin";
import { AdminLogin } from "@/components/admin/admin-login";
import { StatsView } from "@/components/admin/stats-view";

export const dynamic = "force-dynamic";

export default async function EstadisticasPage() {
  if (!(await isAdminSession())) return <AdminLogin />;
  return <StatsView />;
}
