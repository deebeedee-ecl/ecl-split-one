import { handleAdminLogin } from "@/lib/admin-login-handler";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleAdminLogin(request);
}
