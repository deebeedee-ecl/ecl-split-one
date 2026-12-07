import { loadAdminEloPlayers } from "@/lib/admin-elo-players";
import { adminAuthorizationFailure, authorizeAdminRequest } from "@/lib/admin-session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const authorization = await authorizeAdminRequest(request);
  if (!authorization.ok) return adminAuthorizationFailure(authorization);
  return loadAdminEloPlayers();
}
