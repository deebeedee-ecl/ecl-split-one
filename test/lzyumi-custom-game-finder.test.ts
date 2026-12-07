import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { NextRequest } from "next/server";
import { middleware } from "../middleware";
import {
  evaluateFinderCandidate,
  parseFinderGameTime,
  selectFinderHistoryCandidates,
  verifyFinderIdentity,
} from "../lib/lzyumi-custom-game-finder";

test("verified lookup accepts a bare-name response only for the exact full Riot identity and server", () => {
  const identity = verifyFinderIdentity({
    battleInfo: { nameInfoNew: "Peter#43636", openId: "private-open-id", areaId: 1 },
    data: [{ gameId: "game-1", titleTime: "11-12 20:00:00" }],
  }, "Peter#43636", 1);
  assert.equal(identity.resolvedRiotId, "Peter#43636");
  assert.equal(identity.history.length, 1);
  assert.throws(() => verifyFinderIdentity({
    battleInfo: { nameInfoNew: "Peter#OTHER", openId: "private-open-id", areaId: 1 },
    data: [],
  }, "Peter#43636", 1), /exact Riot ID/);
  assert.throws(() => verifyFinderIdentity({
    battleInfo: { nameInfoNew: "Peter#43636", openId: "private-open-id", areaId: 14 },
    data: [],
  }, "Peter#43636", 1), /selected China server/);
});

test("history timestamps use China time and candidate selection is bounded and deterministic", () => {
  const parsed = parseFinderGameTime({ gameId: "a", titleTime: "11-12 20:03:45" }, "2026-11-12");
  assert.equal(parsed?.playedAt.toISOString(), "2026-11-12T12:03:45.000Z");
  assert.equal(parseFinderGameTime({ gameId: "bad", titleTime: "13-42 29:99:99" }, "2026-11-12"), null);
  const selected = selectFinderHistoryCandidates([
    { gameId: "ranked", titleTime: "11-12 22:00:00", title: "Ranked" },
    { gameId: "custom", titleTime: "11-12 19:00:00", title: "\u65b0\u6a21\u5f0f" },
    { gameId: "custom", titleTime: "11-12 19:00:00", title: "duplicate" },
    { gameId: "outside", titleTime: "11-15 19:00:00", title: "\u65b0\u6a21\u5f0f" },
  ], "2026-11-12", 1, 2);
  assert.deepEqual(selected.map(entry => entry.game.gameId), ["custom", "ranked"]);
});

test("detail confirmation requires a custom game and the verified openId player", () => {
  const players = [
    { nickNameStr: "Peter#43636", openIdNow: "private-open-id", detailChampionId: 126, teamId: 100, position: "TOP", scoreInfo: "5/2/7" },
    { nickNameStr: "Flan#55511", openIdNow: "other-id", detailChampionId: 54, teamId: 200, position: "TOP", scoreInfo: "1/4/3" },
    ...Array.from({ length: 8 }, (_, index) => ({ nickNameStr: `Player${index}#ECL`, openIdNow: `id-${index}`, detailChampionId: index + 1, teamId: index < 4 ? 100 : 200 })),
  ];
  const detail = {
    data: {
      gameType: "CUSTOM_GAME",
      gameMode: "CLASSIC",
      mapId: 11,
      wgBattleDetailInfo: players,
      teamDetails: [{ teamId: 100 }, { teamId: 200 }],
    },
  };
  const result = evaluateFinderCandidate({
    game: { gameId: "provider-game", title: "\u65b0\u6a21\u5f0f - \u7528\u65f630\u520615\u79d2", titleTime: "11-12 20:03:45" },
    detail,
    targetDate: "2026-11-12",
    primaryRiotId: "Peter#43636",
    primaryOpenId: "private-open-id",
    primaryChampion: "Jayce",
    opponentRiotId: "Flan#55511",
    opponentChampion: "Malphite",
    championNames: new Map([["126", "Jayce"], ["54", "Malphite"]]),
  });
  assert.ok(result);
  assert.equal(result.gameType, "CUSTOM_GAME");
  assert.equal(result.durationSeconds, 1815);
  assert.deepEqual(result.clues, {
    localizedCustomLabel: true,
    primaryChampion: true,
    opponentFound: true,
    opponentOnOtherTeam: true,
    opponentChampion: true,
  });
  assert.equal(JSON.stringify(result).includes("private-open-id"), false);
  assert.equal(evaluateFinderCandidate({
    game: { gameId: "matched", titleTime: "11-12 20:03:45" },
    detail: { ...detail, data: { ...detail.data, gameType: "MATCHED_GAME" } },
    targetDate: "2026-11-12",
    primaryRiotId: "Peter#43636",
    primaryOpenId: "private-open-id",
  }), null);
  assert.equal(evaluateFinderCandidate({
    game: { gameId: "wrong-identity", titleTime: "11-12 20:03:45" },
    detail,
    targetDate: "2026-11-12",
    primaryRiotId: "Peter#43636",
    primaryOpenId: "different-open-id",
  }), null);
});

test("admin finder stays on the read-only authenticated broker flow", async () => {
  const source = await readFile("app/(public)/admin/game-finder/CustomGameFinderClient.tsx", "utf8");
  assert.match(source, /adminFetch\(searchEndpoint/);
  assert.match(source, /method:\s*["']POST["']/);
  assert.match(source, /ecl-searched-player/);
  assert.doesNotMatch(source, /\/api\/lzyumi-sign|fetchLzyumiBrowserResponse|signedUrl/);
  assert.doesNotMatch(source, /report-match|publishSemifinals|prisma/);
});

test("custom-game finder keeps production admin protection and a preview-only verification surface", async () => {
  const [adminPage, previewPage, previewRoute, sharedRoute, legacyPage, hubShell, hubScaffold, middlewareSource] = await Promise.all([
    readFile("app/(public)/admin/game-finder/page.tsx", "utf8"),
    readFile("app/(public)/preview/game-finder/page.tsx", "utf8"),
    readFile("app/api/preview/game-finder/search/route.ts", "utf8"),
    readFile("lib/game-finder-route.ts", "utf8"),
    readFile("app/(hub)/hub/search-engine/page.tsx", "utf8"),
    readFile("app/(hub)/hub/_components/HubShell.tsx", "utf8"),
    readFile("app/(hub)/hub/_components/HubScaffold.tsx", "utf8"),
    readFile("middleware.ts", "utf8"),
  ]);

  assert.match(adminPage, /GameFinderPageContent/);
  assert.match(adminPage, /\/api\/admin\/game-finder\/search/);
  assert.match(previewPage, /process\.env\.VERCEL_ENV !== "preview"/);
  assert.match(previewPage, /notFound\(\)/);
  assert.match(previewPage, /GameFinderPageContent/);
  assert.match(previewPage, /index:\s*false/);
  assert.match(previewPage, /\/api\/preview\/game-finder\/search/);
  assert.match(previewRoute, /process\.env\.VERCEL_ENV !== "preview"/);
  assert.match(previewRoute, /status:\s*404/);
  assert.match(sharedRoute, /import "server-only"/);
  assert.match(sharedRoute, /searchCustomGamesThroughBroker/);
  assert.match(sharedRoute, /Cache-Control[\s\S]*no-store/);
  assert.doesNotMatch(sharedRoute, /create\(|update\(|delete\(|upsert\(|\/api\/lzyumi-sign/);
  assert.match(legacyPage, /redirect\("\/admin\/game-finder"\)/);
  assert.doesNotMatch(hubShell, /Game Finder|\/hub\/search-engine/);
  assert.doesNotMatch(hubScaffold, /Search Engine|\/hub\/search-engine/);
  assert.match(middlewareSource, /"\/admin\/:path\*"/);
  assert.doesNotMatch(middlewareSource, /preview\/game-finder/);
});

test("admin game finder redirects an unauthenticated request to admin login", async () => {
  const response = await middleware(new NextRequest("https://eclchina.lol/admin/game-finder"));
  const location = response.headers.get("location");

  assert.equal(response.status, 307);
  assert.ok(location);
  const loginUrl = new URL(location);
  assert.equal(loginUrl.pathname, "/admin/login");
  assert.equal(loginUrl.searchParams.get("next"), "/admin/game-finder");
});
