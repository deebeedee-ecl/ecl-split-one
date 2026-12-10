import assert from "node:assert/strict";
import test from "node:test";
import { seasonPeakRanks } from "../lib/season-peak-ranks";

type Result = [gameId: string, epochTimeMs: number, lpChange: number];

const start = Date.parse("2026-10-01T05:00:00Z");
const day = 86_400_000;

function row(playerId: string, name: string, seasonResults: Result[] | null, playedBeforeSeason = false) {
  return { playerId, name, playedBeforeSeason, seasonResults };
}

function result(gameId: string, offsetDays: number, lpChange: number): Result {
  return [gameId, start + day * offsetDays, lpChange];
}

test("peak is the best position reached against the field across the season", () => {
  const peaks = seasonPeakRanks([
    row("a", "Alpha", [result("g1", 0, 50), result("g2", 1, -80)]),
    row("b", "Beta", [result("g1", 0, 40), result("g3", 2, 50)]),
    row("c", "Charlie", [result("g2", 1, 200), result("g3", 2, 1)]),
  ], new Date(start + day * 3));

  // Beta's own highest rating exceeds Alpha's, but Beta never led the ladder.
  assert.equal(peaks.get("a"), 1);
  assert.equal(peaks.get("b"), 2);
  assert.equal(peaks.get("c"), 1);
});

test("one game changes all its participants' standings together despite timestamp skew", () => {
  const peaks = seasonPeakRanks([
    row("b", "Beta", [["g1", start, 60]]),
    row("z", "Zulu", [["g1", start + 3, 70]]),
  ], new Date(start + day));

  assert.equal(peaks.get("b"), 2);
  assert.equal(peaks.get("z"), 1);
});

test("different games recorded at the same instant share one standings checkpoint", () => {
  const players = [
    row("a", "Alpha", [result("one", 0, 65)]),
    row("b", "Beta", [result("two", 0, 75)]),
  ];
  for (const entries of [players, [...players].reverse()]) {
    const peaks = seasonPeakRanks(entries, new Date(start + day));
    assert.equal(peaks.get("a"), 2);
    assert.equal(peaks.get("b"), 1);
  }
});

test("preseason players count as 800-point opponents; debutants enter with their first game", () => {
  const peaks = seasonPeakRanks([
    row("returning", "Returning", null, true),
    row("early", "Early", [result("g1", 0, -10)]),
    row("late", "Late", [result("g2", 1, 70)]),
    row("never", "Never played", []),
  ], new Date(start + day * 2));

  assert.equal(peaks.get("early"), 2);
  assert.equal(peaks.get("late"), 1);
  assert.equal(peaks.has("returning"), false);
  assert.equal(peaks.has("never"), false);
});

test("a player can peak between two reports at China midnight due to another player's decay", () => {
  // At 00:00 China time on Oct 13 Alpha drops from 960 to 950, below Beta's 955.
  // Alpha's next game at 00:30 retakes first place before midnight UTC.
  const nextGame = Date.parse("2026-10-12T16:30:00Z");
  const peaks = seasonPeakRanks([
    row("a", "Alpha", [result("g1", 0, 200), ["g3", nextGame, 85]]),
    row("b", "Beta", [result("g2", 6, 155)]),
  ], new Date(nextGame + 1000));

  assert.equal(peaks.get("a"), 1);
  assert.equal(peaks.get("b"), 1);
});

test("equal ratings are ranked by games played, then canonical name", () => {
  const peaks = seasonPeakRanks([
    row("id-first", "Charlie", [result("g1", 0, 90), result("g2", 1, 0)]),
    row("id-last", "Bravo", [result("g1", 0, 90), result("g2", 1, 0)]),
    row("debutant", "Aardvark", [result("g2", 1, 90)]),
  ], new Date(start + day * 2));

  assert.equal(peaks.get("id-last"), 1);
  assert.equal(peaks.get("id-first"), 2);
  assert.equal(peaks.get("debutant"), 3);
});

test("a game at a China midnight and the corresponding decay produce only one ladder", () => {
  const midnight = Date.parse("2026-10-12T16:00:00Z");
  const peaks = seasonPeakRanks([
    row("a", "Alpha", [result("g1", 0, 200), ["g3", midnight, 85]]),
    row("b", "Beta", [result("g2", 6, 155)]),
  ], new Date(midnight + 1000));
  assert.equal(peaks.get("b"), 2);
});

test("identical names and records retain the same ordinal regardless of query row order", () => {
  const players = [
    row("b", "Same", [result("g1", 0, 25)]),
    row("a", "Same", [result("g1", 0, 25)]),
  ];
  for (const entries of [players, [...players].reverse()]) {
    const peaks = seasonPeakRanks(entries, new Date(start));
    assert.equal(peaks.get("a"), 1);
    assert.equal(peaks.get("b"), 2);
  }
});

test("a temporary peak after the final report survives both players reaching the decay floor", () => {
  const peaks = seasonPeakRanks([
    row("a", "Alpha", [result("g1", 0, 100)]),
    row("b", "Beta", [result("g2", 1, 95)]),
  ], new Date(start + day * 40));
  // Beta briefly leads on day 8, then loses the name tie-breaker at 600.
  assert.equal(peaks.get("b"), 1);
});

test("rebuilding after a result correction uses the corrected changes", () => {
  const before = row("a", "Alpha", [result("g1", 0, 56)]);
  const corrected = row("a", "Alpha", [result("g1", 0, -20)]);
  const other = row("b", "Beta", [result("g1", 0, 30)]);
  const now = new Date(start + day);
  assert.equal(seasonPeakRanks([before, other], now).get("b"), 2);
  const peaks = seasonPeakRanks([corrected, other], now);
  assert.equal(peaks.get("a"), 2);
  assert.equal(peaks.get("b"), 1);
});

test("a new stat days later does not shift the existing game participants in time", () => {
  const peaks = seasonPeakRanks([
    row("a", "Alpha", [result("g1", 0, 100)]),
    row("b", "Beta", [result("g2", 1, 80)]),
    row("c", "Charlie", [result("g1", 2, 200)]),
  ], new Date(start + day * 3));
  assert.equal(peaks.get("a"), 1);
  assert.equal(peaks.get("b"), 2);
  assert.equal(peaks.get("c"), 1);
});
