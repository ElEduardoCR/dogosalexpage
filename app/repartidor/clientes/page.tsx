import { isAdminSession } from "@/lib/server/admin";
import { AdminLogin } from "@/components/admin/admin-login";
import { CustomersTable } from "@/components/admin/customers-table";

export const dynamic = "force-dynamic";

export default async function ClientesPage() {
  if (!(await isAdminSession())) return <AdminLogin />;
  return <CustomersTable />;
}
