import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const brandedCopy = /lzyumi|external data provider|third[- ]party provider/i;

test("public and companion copy do not identify the match-data integration", async () => {
  const [news, finderIntro, companion, companionChinese] = await Promise.all([
    readFile("app/(public)/news/page.tsx", "utf8"),
    readFile("app/(public)/admin/game-finder/GameFinderPageContent.tsx", "utf8"),
    readFile("companion/src/index.html", "utf8"),
    readFile("companion/src/zh.js", "utf8"),
  ]);

  for (const source of [news, finderIntro, companion, companionChinese]) {
    assert.doesNotMatch(source, brandedCopy);
  }
});

test("interactive copy and returned errors use only ECL feature language", async () => {
  const [finder, tournamentAdmin, reportJobs, browserContract, kookCommands] = await Promise.all([
    readFile("app/(public)/admin/game-finder/CustomGameFinderClient.tsx", "utf8"),
    readFile("app/(public)/admin/split-ii/page.tsx", "utf8"),
    readFile("app/api/jobs/inhouse-report/route.ts", "utf8"),
    readFile("lib/lzyumi-browser-contract.ts", "utf8"),
    readFile("lib/kook-commands.ts", "utf8"),
  ]);

  assert.doesNotMatch(finder, /Lzyumi history|provider failures|private provider/i);
  assert.match(finder, /Private game ID/);
  assert.doesNotMatch(tournamentAdmin, /Lzyumi provider|private provider|provide providerId/i);
  assert.match(tournamentAdmin, /Private game ID/);
  assert.doesNotMatch(reportJobs, /reply:\s*clean\(body\.error\)|Lzyumi still has not exposed/i);
  assert.doesNotMatch(browserContract, /reach the provider|provider code/i);
  assert.doesNotMatch(kookCommands, /while Lzyumi finishes syncing/i);
});
