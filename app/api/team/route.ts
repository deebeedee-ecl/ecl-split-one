import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getAccountFromRequest } from "@/lib/account-auth";
import { hasAdminSession } from "@/lib/admin-session";
import { prisma } from "@/lib/prisma";
import { acceptsEventApplications, worldCupEvent } from "@/lib/event-lifecycle";

const privateHeaders = { "Cache-Control": "private, no-store" };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function textField(record: Record<string, unknown>, name: string) {
  return String(record[name] ?? "").trim();
}

export async function GET(req: NextRequest) {
  try {
    const registrations = req.nextUrl.searchParams.get("registrations");

    if (registrations === "1" || registrations === "true") {
      if (!(await hasAdminSession(req))) {
        return NextResponse.json(
          { error: "Admin access required" },
          { status: 401, headers: privateHeaders },
        );
      }

      const teams = await prisma.teamRegistration.findMany({
        orderBy: {
          submittedAt: "desc",
        },
      });

      return NextResponse.json(teams, { headers: privateHeaders });
    }

    const teams = await prisma.team.findMany({
      orderBy: {
        name: "asc",
      },
      select: {
        id: true,
        name: true,
        logoUrl: true,
        kitUrl: true,
        createdAt: true,
      },
    });

    return NextResponse.json(teams);
  } catch (error) {
    console.error("GET /api/team error:", error);

    return NextResponse.json(
      { error: "Failed to fetch teams" },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const rawBody: unknown = await req.json();
    const body = isRecord(rawBody) ? rawBody : {};
    const isWorldCupRegistration =
      textField(body, "eventId") === worldCupEvent.id ||
      ["country", "countryCode", "countryFlag"].some((field) => textField(body, field));
    if (isWorldCupRegistration && !acceptsEventApplications(worldCupEvent)) {
      return NextResponse.json(
        { error: `${worldCupEvent.name} team registration is closed.` },
        { status: 409, headers: privateHeaders },
      );
    }
    const account = await getAccountFromRequest(req);
    const captainProfile = account
      ? await prisma.accountProfile.findUnique({
          where: { userId: account.id },
          select: {
            id: true,
            userId: true,
            displayName: true,
            email: true,
            riotName: true,
            riotTag: true,
            primaryRole: true,
            secondaryRole: true,
            nationality: true,
          },
        })
      : null;

    const rawPlayers = Array.isArray(body.players) ? body.players.filter(isRecord) : [];

    const players = rawPlayers.map((player) => ({
      playerName: textField(player, "playerName"),
      riotName: textField(player, "riotName"),
      riotTag: textField(player, "riotTag"),
      currentRank: textField(player, "currentRank") || textField(player, "rank"),
      primaryRole: textField(player, "primaryRole"),
      secondaryRole: textField(player, "secondaryRole"),
      nationality: textField(player, "nationality"),
      countryCode: textField(player, "countryCode"),
      countryFlag: textField(player, "countryFlag"),
    }));

    const teamCountry = {
      teamCountry: String(body.country || "").trim(),
      teamCountryCode: String(body.countryCode || "").trim(),
      teamCountryFlag: String(body.countryFlag || "").trim(),
      captainProfileId: captainProfile?.id ?? "",
      captainUserId: captainProfile?.userId ?? "",
    };
    const captainAsPlayer = captainProfile
      ? {
          playerName: captainProfile.displayName,
          riotName: captainProfile.riotName,
          riotTag: captainProfile.riotTag ?? "",
          currentRank: "",
          primaryRole: captainProfile.primaryRole,
          secondaryRole: captainProfile.secondaryRole ?? "",
          nationality: captainProfile.nationality ?? "",
          countryCode: "",
          countryFlag: "",
          ...teamCountry,
        }
      : null;
    const savedPlayers =
      players.length > 0
        ? players.map((player) => ({
            ...player,
            ...teamCountry,
          }))
        : captainAsPlayer
          ? [captainAsPlayer]
          : [teamCountry];

    const team = await prisma.teamRegistration.create({
      data: {
        teamName: String(body.teamName || "").trim(),
        captainName: String(body.captainName || captainProfile?.displayName || "").trim(),
        captainEmail: String(captainProfile?.email || account?.email || body.captainEmail || "").trim(),
        players: savedPlayers,
      },
    });

    return NextResponse.json(team, { status: 201 });
  } catch (error) {
    console.error("POST /api/team error:", error);

    return NextResponse.json(
      { error: "Failed to create team registration" },
      { status: 500 }
    );
  }
}
