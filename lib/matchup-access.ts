import { getAccountFromRequest } from "./account-auth";
import { prisma } from "./prisma";

const access = {
  authenticate: getAccountFromRequest,
  viewerProfile(userId: string) {
    return prisma.accountProfile.findUnique({ where: { userId }, select: { id: true } });
  },
};

export async function requireMatchupViewer(
  request: Request,
  dependencies: {
    authenticate(request: Request): Promise<{ id: string } | null>;
    viewerProfile(userId: string): Promise<{ id: string } | null>;
  } = access,
): Promise<Response | null> {
  const headers = { "Cache-Control": "private, no-store" };
  const account = await dependencies.authenticate(request);
  if (!account) return Response.json({ message: "Not authenticated" }, { status: 401, headers });
  const viewer = await dependencies.viewerProfile(account.id);
  if (!viewer) return Response.json({ message: "Hub profile required" }, { status: 403, headers });
  return null;
}
