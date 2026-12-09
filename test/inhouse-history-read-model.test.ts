import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  InhouseArchiveView,
  InhouseMatchDetailView,
} from "../app/(hub)/hub/inhouses/InhouseMatchViews";
import { InhouseMatchHistoryClient } from "../app/(hub)/hub/inhouses/InhouseMatchHistoryClient";
import {
  decodeInhouseArchiveCursor,
  fetchInhouseArchivePage,
  fetchInhouseMatchDetail,
  fetchRecentInhouseMatches,
  INHOUSE_ARCHIVE_PAGE_SIZE,
  InvalidInhouseArchiveCursorError,
  loadChampionNames,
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

test("legacy provider evidence preserves the displayed match projection", async () => {
  const wgPlayer = (
    nickNameStr: string,
    detailChampionId: string,
    position: string,
    teamId: string,
    scoreInfo: string,
    goldEarned: number,
    totalDamageDealt: number,
    win: "Win" | "Fail",
    flags: { wasMvp?: string; wasSvp?: string } = {},
  ) => ({
    nickNameStr,
    detailChampionId,
    position,
    teamId,
    scoreInfo,
    goldEarned,
    totalDamageDealt,
    win,
    ...flags,
  });
  const legacyFixture = {
    ...detailFixture,
    games: [{
      ...detailFixture.games[0],
      durationSeconds: null,
      ocrRawJson: {
        recentMatch: { title: "召唤师峡谷 用时31分05秒" },
        detail: { data: {
          wgBattleDetailInfo: [
            wgPlayer("Blue Player#CN1", "266", "TOP", "100", "8/2/7", 14, 24, "Win", { wasMvp: "1" }),
            wgPlayer("Blue Jungle#CN1", "64", "JUNGLE", "100", "3/1/10", 12, 18, "Win"),
            wgPlayer("Blue Mid#CN1", "103", "MID", "100", "5/2/8", 13, 20, "Win"),
            wgPlayer("Blue ADC#CN1", "222", "ADC", "100", "7/1/6", 15, 25, "Win"),
            wgPlayer("Blue Support#CN1", "117", "SUPPORT", "100", "1/3/15", 9, 8, "Win"),
            wgPlayer("Red Top#CN1", "516", "TOP", "200", "2/5/4", 10, 12, "Fail"),
            wgPlayer("Red Jungle#CN1", "234", "JUNGLE", "200", "3/4/3", 11, 15, "Fail"),
            wgPlayer("Red Player#CN1", "238", "MID", "200", "2/8/4", 10, 12, "Fail", { wasSvp: "1" }),
            wgPlayer("Red ADC#CN1", "51", "ADC", "200", "4/4/2", 12, 18, "Fail"),
            wgPlayer("Red Support#CN1", "111", "SUPPORT", "200", "0/3/7", 8, 6, "Fail"),
          ],
          teamDetails: [
            {
              teamId: "100",
              win: "Win",
              totalTurretsKilled: 9,
              totalDampenKilled: 2,
              totalDragonKills: 3,
              totalBaronKills: 1,
              banInfoList: [{ championId: "1" }, { banChampionId: "2" }],
            },
            {
              teamId: "200",
              win: "Fail",
              totalTurretsKilled: 3,
              totalDampenKilled: 0,
              totalDragonKills: 1,
              totalBaronKills: 0,
              banInfoList: [{ championId: "3" }],
            },
          ],
        } },
      },
    }],
  };
  const db = {
    match: {
      findFirst: async () => legacyFixture,
      findMany: async () => { throw new Error("stable IDs must not scan the archive"); },
    },
  };

  const match = await fetchInhouseMatchDetail(legacyFixture.id, db as never);

  assert.ok(match);
  assert.equal(match.duration, "31:05");
  assert.deepEqual(match.stats, {
    kda: ["24/9/46", "11/24/20"],
    gold: ["63.0K", "51.0K"],
    towers: ["9", "3"],
    grubs: ["2", "0"],
    heralds: ["–", "–"],
    drakes: ["3", "1"],
    elders: ["–", "–"],
    barons: ["1", "0"],
  });
  assert.deepEqual(match.blueDraft, ["1", "2"]);
  assert.deepEqual(match.redDraft, ["3"]);
  assert.deepEqual(match.blueDamage.map((row) => row[4]), ["TOP", "JUNGLE", "MID", "ADC", "SUPPORT"]);
  assert.equal(match.blueDamage[0][5], "Aatrox");
  assert.deepEqual(match.blueDamage[0].slice(6), [25, 1_500, 1_525]);
  assert.equal(match.redDamage[2][5], "Zed");
  assert.deepEqual(match.redDamage[2].slice(6), [-18, 1_480, 1_462]);
  assert.deepEqual(match.standouts, {
    mvp: ["Blue Player#CN1", "266", "8/2/7", "Aatrox"],
    svp: ["Red Player#CN1", "238", "2/8/4", "Zed"],
  });
});

test("detail presentation renders the bounded live-match DTO", async () => {
  const db = {
    match: {
      findFirst: async () => detailFixture,
      findMany: async () => { throw new Error("detail rendering must not load the archive"); },
    },
  };
  const match = await fetchInhouseMatchDetail(detailFixture.id, db as never);

  assert.ok(match);
  const html = renderToStaticMarkup(createElement(InhouseMatchDetailView, { match }));
  assert.match(html, /IH - 101/);
  assert.match(html, /Blue Side/);
  assert.match(html, /Red Side/);
  assert.match(html, /30:45/);
  assert.match(html, /ECL Ranked Inhouses/);
});

test("archive and standalone detail render outside the interactive client boundary", async () => {
  const [recentClient, views, archivePage, detailPage] = await Promise.all([
    readFile("app/(hub)/hub/inhouses/InhouseMatchHistoryClient.tsx", "utf8"),
    readFile("app/(hub)/hub/inhouses/InhouseMatchViews.tsx", "utf8"),
    readFile("app/(hub)/hub/inhouses/archive/page.tsx", "utf8"),
    readFile("app/(hub)/hub/inhouses/[matchId]/page.tsx", "utf8"),
  ]);

  assert.match(recentClient, /^"use client";/);
  assert.match(recentClient, /import \{ InhouseMatchReport \} from "\.\/InhouseMatchViews"/);
  assert.doesNotMatch(recentClient, /InhouseArchiveView|InhouseMatchDetailView/);
  assert.doesNotMatch(views, /^"use client";/);
  assert.match(views, /export function InhouseArchiveView/);
  assert.match(views, /export function InhouseMatchDetailView/);
  assert.match(views, /export function InhouseMatchReport/);
  assert.doesNotMatch(views, /GoldDiffChart|buildGoldDiffAreas/);
  assert.match(archivePage, /from "\.\.\/InhouseMatchViews"/);
  assert.match(detailPage, /from "\.\.\/InhouseMatchViews"/);
});

test("archive keyset pagination is bounded, deterministic, and has no duplicate or missing rows", async () => {
  const rows = Array.from({ length: 55 }, (_, index) => ({
    ...summaryFixture,
    id: `11111111-1111-4111-8111-${String(999_999_999_999 - index).padStart(12, "0")}`,
    roundLabel: `IH - ${200 - index}`,
    createdAt: new Date(Date.UTC(2026, 11, 8, 12, 0, 0) - Math.floor(index / 3) * 1_000),
  })).sort((left, right) => (
    right.createdAt.getTime() - left.createdAt.getTime()
      || right.id.localeCompare(left.id)
  ));
  const queries: Record<string, unknown>[] = [];
  const db = {
    match: {
      findMany: async (args: Record<string, unknown>) => {
        queries.push(args);
        const and = (args.where as { AND?: unknown[] }).AND;
        const boundary = and?.[1] as {
          OR?: [
            { createdAt: { lt: Date } },
            { createdAt: Date; id: { lt: string } },
          ];
        } | undefined;
        const createdAt = boundary?.OR?.[1].createdAt;
        const id = boundary?.OR?.[1].id.lt;
        const filtered = createdAt && id
          ? rows.filter((row) => (
              row.createdAt < createdAt
                || (row.createdAt.getTime() === createdAt.getTime() && row.id < id)
            ))
          : rows;
        return filtered.slice(0, args.take as number);
      },
    },
  };

  const firstPage = await fetchInhouseArchivePage(null, db as never);
  assert.equal(firstPage.matches.length, INHOUSE_ARCHIVE_PAGE_SIZE);
  assert.ok(firstPage.nextCursor);
  const decoded = decodeInhouseArchiveCursor(firstPage.nextCursor);
  assert.equal(decoded?.id, rows[INHOUSE_ARCHIVE_PAGE_SIZE - 1].id);
  assert.equal(decoded?.createdAt.getTime(), rows[INHOUSE_ARCHIVE_PAGE_SIZE - 1].createdAt.getTime());

  const secondPage = await fetchInhouseArchivePage(firstPage.nextCursor, db as never);
  assert.equal(secondPage.matches.length, INHOUSE_ARCHIVE_PAGE_SIZE);
  assert.equal(new Set([...firstPage.matches, ...secondPage.matches].map((match) => match.routeId)).size, 50);
  assert.deepEqual(
    [...firstPage.matches, ...secondPage.matches].map((match) => match.routeId),
    rows.slice(0, 50).map((row) => row.id),
  );

  assert.equal(queries[0].take, INHOUSE_ARCHIVE_PAGE_SIZE + 1);
  assert.equal("include" in queries[0], false);
  const gameSelect = (queries[0].select as {
    games: { select: Record<string, unknown> };
  }).games.select;
  assert.deepEqual(Object.keys(gameSelect), ["durationSeconds"]);
  const cursorBoundary = ((queries[1].where as { AND: unknown[] }).AND[1] as {
    OR: [{ createdAt: { lt: Date } }, { createdAt: Date; id: { lt: string } }];
  }).OR;
  assert.equal(cursorBoundary[0].createdAt.lt.getTime(), decoded?.createdAt.getTime());
  assert.equal(cursorBoundary[1].id.lt, decoded?.id);
});

test("archive rejects malformed cursors before querying the database", async () => {
  let queryCount = 0;
  const db = { match: { findMany: async () => { queryCount += 1; return []; } } };
  await assert.rejects(
    fetchInhouseArchivePage("not-a-valid-cursor", db as never),
    InvalidInhouseArchiveCursorError,
  );
  assert.equal(queryCount, 0);
});

test("champion metadata reuses one parsed build-asset map per process", async () => {
  const firstLoad = loadChampionNames();
  const secondLoad = loadChampionNames();
  assert.equal(firstLoad, secondLoad);
  const names = await firstLoad;
  assert.equal(names.get("238"), "Zed");
});

test("bounded inhouse caches are invalidated only after supported accepted-result commits", async () => {
  const [cacheSource, reportSource, manualImportSource] = await Promise.all([
    readFile("lib/inhouse-read-cache.ts", "utf8"),
    readFile("app/api/kook/inhouse/report/route.ts", "utf8"),
    readFile("app/api/jobs/manual-inhouse-import/route.ts", "utf8"),
  ]);

  assert.match(cacheSource, /INHOUSE_READ_CACHE_SECONDS = 300/);
  assert.equal((cacheSource.match(/unstable_cache\(/g) ?? []).length, 2);
  assert.match(cacheSource, /return after \? fetchInhouseArchivePage\(after\) : fetchCachedFirstInhouseArchivePage\(\)/);
  assert.match(cacheSource, /revalidateTag\(INHOUSE_READ_CACHE_TAG, \{ expire: 0 \}\)/);

  const reportCommit = reportSource.indexOf("ingestion = await applyIngestion()");
  const reportInvalidation = reportSource.indexOf("invalidateInhouseReadCache()");
  assert.ok(reportCommit >= 0 && reportInvalidation > reportCommit);
  assert.match(manualImportSource, /const result = await applyRankedInhouseImport/);
  assert.match(manualImportSource, /result\.insertedGames > 0 \|\| result\.changedExistingStatRows > 0/);
});

test("an empty successful read renders honest list and archive empty states", async () => {
  const db = { match: { findMany: async () => [] } };
  assert.deepEqual(await fetchRecentInhouseMatches(db as never), []);

  const recentHtml = renderToStaticMarkup(createElement(InhouseMatchHistoryClient, {
    liveMatches: [],
  }));
  const archiveHtml = renderToStaticMarkup(createElement(InhouseArchiveView, {
    liveMatches: [],
  }));

  assert.match(recentHtml, /No ranked inhouse matches yet/);
  assert.match(archiveHtml, /No archived inhouse matches yet/);
  assert.doesNotMatch(`${recentHtml}${archiveHtml}`, /ecl\.gg .* sample/i);
});

test("archive renders cursor navigation without exposing cursor contents as data", () => {
  const html = renderToStaticMarkup(createElement(InhouseArchiveView, {
    liveMatches: [{
      routeId: summaryFixture.id,
      id: summaryFixture.roundLabel,
      date: "8 Dec",
      blue: "Blue Side",
      red: "Red Side",
      score: "1 - 0",
      duration: "30:45",
      stage: "ECL Ranked Inhouses",
      game: summaryFixture.roundLabel,
    }],
    nextCursor: "opaque-cursor",
    isFirstPage: false,
  }));
  assert.match(html, /Newest/);
  assert.match(html, /Older matches/);
  assert.match(html, /after=opaque-cursor/);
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
