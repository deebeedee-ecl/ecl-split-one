import { requireMatchupViewer } from "@/lib/matchup-access";
import { getProfileMatchups } from "@/lib/matchup-data";

export const preferredRegion = "icn1";
const headers = { "Cache-Control": "private, no-store" };

export async function GET(request: Request) {
  try {
    const denied = await requireMatchupViewer(request);
    if (denied) return denied;

    const ids = new URL(request.url).searchParams.getAll("profileId");
    if (ids.length !== 1 || !/^[a-zA-Z0-9_-]{1,128}$/.test(ids[0])) {
      return Response.json({ message: "Invalid player ID" }, { status: 400, headers });
    }
    const profile = await getProfileMatchups(ids[0]);
    if (!profile) return Response.json({ message: "Player not found" }, { status: 404, headers });
    return Response.json(profile, { headers });
  } catch {
    return Response.json({ message: "Matchup stats could not be loaded" }, { status: 503, headers });
  }
}
