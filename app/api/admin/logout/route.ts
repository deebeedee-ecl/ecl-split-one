import { handleAdminLogout } from "@/lib/admin-logout-handler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleAdminLogout(request);
}
