import { getAccountFromRequest } from "@/lib/account-auth";
import { getDirectoryAvatarThumbnails } from "@/lib/player-directory-avatars";
import { prisma } from "@/lib/prisma";

export const runtime = "nodejs";
export const preferredRegion = "icn1";

export async function POST(request: Request) {
  const headers = { "Cache-Control": "private, no-store" };
  const account = await getAccountFromRequest(request);
  if (!account) return Response.json({ message: "Not authenticated" }, { status: 401, headers });

  const body = await request.json().catch(() => null);
  const ids: unknown = body?.ids;
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > 24 ||
      !ids.every((id): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{1,128}$/.test(id))) {
    return Response.json({ message: "Invalid player IDs" }, { status: 400, headers });
  }

  // Match the directory's Hub access gate, which requires a completed viewer profile.
  const viewer = await prisma.accountProfile.findUnique({ where: { userId: account.id }, select: { id: true } });
  if (!viewer) return Response.json({ message: "Hub profile required" }, { status: 403, headers });

  const avatars = await getDirectoryAvatarThumbnails([...new Set(ids)]);
  return Response.json({ avatars }, { headers });
}
