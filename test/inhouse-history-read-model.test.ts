import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  InhouseArchiveClient,
  InhouseMatchHistoryClient,
} from "../app/(hub)/hub/inhouses/InhouseMatchHistoryClient";
import {
  fetchInhouseArchiveMatches,
  fetchInhouseMatchDetail,
  fetchRecentInhouseMatches,
  INHOUSE_ARCHIVE_PR1_LIMIT,
  RECENT_INHOUSE_MATCH_LIMIT,
} from "../lib/inhouse-matches";

const detailFixture = {
  id: "11111111-1111-4111-8111-111111111111",
  roundLabel: "IH - 101",
  homeTeamId: "blue-team",
  awayTeamId: "red-team",
  winnerTeamId: "blue-team",
  homeScore: 1,
  awayScore: 0,
  createdAt: new Date("2026-12-08T12:00:00.000Z"),
  games: [{
    durationSeconds: 1_845,
    homeTowers: 9,
    awayTowers: 3,
    homeInhibitors: 2,
    awayInhibitors: 0,
    homeBarons: 1,
    awayBarons: 0,
    homeDrakes: 3,
    awayDrakes: 1,
    ocrRawJson: null,
    playerStats: [
      {
        riotName: "Blue Player",
        riotTag: "CN1",
        teamId: "blue-team",
        kills: 8,
        deaths: 2,
        assists: 7,
        gold: 14_000,
        damage: 24_000,
        lpChange: 25,
        eloBefore: 1_500,
        eloAfter: 1_525,
      },
      {
        riotName: "Red Player",
        riotTag: "CN1",
        teamId: "red-team",
        kills: 2,
        deaths: 8,
        assists: 4,
        gold: 10_000,
        damage: 12_000,
        lpChange: -18,
        eloBefore: 1_480,
        eloAfter: 1_462,
      },
    ],
  }],
};

const summaryFixture = {
  id: detailFixture.id,
  roundLabel: detailFixture.roundLabel,
  homeScore: detailFixture.homeScore,
  awayScore: detailFixture.awayScore,
  createdAt: detailFixture.createdAt,
  games: [{ durationSeconds: detailFixture.games[0].durationSeconds }],
};

test("recent inhouse read is bounded and preserves a live match projection", async () => {
  let query: Record<string, unknown> | undefined;
  const db = {
    match: {
      findMany: async (args: Record<string, unknown>) => {
        query = args;
        return [detailFixture];
      },
    },
  };

  const matches = await fetchRecentInhouseMatches(db as never);

  assert.equal(query?.take, RECENT_INHOUSE_MATCH_LIMIT);
  assert.equal("include" in (query ?? {}), false);
  const select = query?.select as {
    games: { take: number; select: Record<string, unknown> };
  };
  assert.equal(select.games.take, 1);
  assert.equal(select.games.select.ocrRawJson, true);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].routeId, detailFixture.id);
  assert.equal(matches[0].score, "1 - 0");
  assert.equal(matches[0].duration, "30:45");
  assert.equal(matches[0].blueDamage[0][6], 25);
});

test("archive uses a separate bounded summary query without raw evidence or player stats", async () => {
  let query: Record<string, unknown> | undefined;
  const db = {
    match: {
      findMany: async (args: Record<string, unknown>) => {
        query = args;
        return [summaryFixture];
      },
    },
  };

  const matches = await fetchInhouseArchiveMatches(db as never);

  assert.equal(query?.take, INHOUSE_ARCHIVE_PR1_LIMIT);
  assert.equal("include" in (query ?? {}), false);
  const gameSelect = (query?.select as {
    games: { select: Record<string, unknown> };
  }).games.select;
  assert.deepEqual(Object.keys(gameSelect), ["durationSeconds"]);
  assert.equal(matches[0].routeId, detailFixture.id);
  assert.equal(matches[0].duration, "30:45");
});

test("an empty successful read renders honest list and archive empty states", async () => {
  const db = { match: { findMany: async () => [] } };
  assert.deepEqual(await fetchRecentInhouseMatches(db as never), []);

  const recentHtml = renderToStaticMarkup(createElement(InhouseMatchHistoryClient, {
    liveMatches: [],
  }));
  const archiveHtml = renderToStaticMarkup(createElement(InhouseArchiveClient, {
    liveMatches: [],
  }));

  assert.match(recentHtml, /No ranked inhouse matches yet/);
  assert.match(archiveHtml, /No archived inhouse matches yet/);
  assert.doesNotMatch(`${recentHtml}${archiveHtml}`, /ecl\.gg .* sample/i);
});

test("read failures propagate to a route error boundary with an explicit retry", async () => {
  const failure = new Error("database unavailable");
  const db = { match: { findMany: async () => { throw failure; } } };

  await assert.rejects(fetchRecentInhouseMatches(db as never), failure);

  const errorBoundary = await readFile(
    "app/(hub)/hub/inhouses/error.tsx",
    "utf8",
  );
  assert.match(errorBoundary, /unstable_retry/);
  assert.match(errorBoundary, /Try again/);
  assert.doesNotMatch(errorBoundary, /liveMatches|fixture/);
});

test("a missing detail ID remains missing and the route invokes notFound", async () => {
  let directLookupCount = 0;
  let labelScanCount = 0;
  const db = {
    match: {
      findFirst: async () => {
        directLookupCount += 1;
        return null;
      },
      findMany: async () => {
        labelScanCount += 1;
        return [];
      },
    },
  };

  assert.equal(await fetchInhouseMatchDetail("missing-match", db as never), null);
  assert.equal(directLookupCount, 0);
  assert.equal(labelScanCount, 1);

  const detailPage = await readFile(
    "app/(hub)/hub/inhouses/[matchId]/page.tsx",
    "utf8",
  );
  assert.match(detailPage, /if \(!match\) notFound\(\)/);
});

test("a detail route fetches one match and never loads the archive", async () => {
  let detailQuery: Record<string, unknown> | undefined;
  const db = {
    match: {
      findFirst: async (args: Record<string, unknown>) => {
        detailQuery = args;
        return detailFixture;
      },
      findMany: async () => {
        throw new Error("detail lookup must not load an archive");
      },
    },
  };

  const match = await fetchInhouseMatchDetail(detailFixture.id, db as never);

  assert.equal((detailQuery?.where as { id: string }).id, detailFixture.id);
  assert.equal("take" in (detailQuery ?? {}), false);
  assert.equal(match?.routeId, detailFixture.id);
});
