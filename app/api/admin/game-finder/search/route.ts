import { handleGameFinderSearch } from "@/lib/game-finder-route";
import { adminAuthorizationFailure, authorizeAdminRequest } from "@/lib/admin-session";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const preferredRegion = "icn1";
export const maxDuration = 120;

export async function POST(request: Request) {
  const authorization = await authorizeAdminRequest(request, { mutation: true });
  if (!authorization.ok) return adminAuthorizationFailure(authorization);
  return handleGameFinderSearch(request);
}
