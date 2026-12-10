import assert from "node:assert/strict";
import test from "node:test";
import { applyInactivityDecay, getInactivityStatus } from "../lib/elo";

// 23:59:59 in China on December 1.
const lastPlayed = new Date("2026-12-01T15:59:59.000Z");

function readAt(storedElo: number, iso: string) {
  const now = new Date(iso);
  const elo = applyInactivityDecay(storedElo, lastPlayed, now);
  return { elo, status: getInactivityStatus(elo, lastPlayed, now) };
}

test("the countdown advances at China midnight and reaches zero with the first actual loss", () => {
  assert.deepEqual(readAt(825, "2026-12-01T15:59:59.500Z"), { elo: 825, status: { kind: "pending", daysUntil: 8 } });
  assert.deepEqual(readAt(825, "2026-12-01T16:00:00.000Z"), { elo: 825, status: { kind: "pending", daysUntil: 7 } });
  assert.deepEqual(readAt(825, "2026-12-08T15:59:59.999Z"), { elo: 825, status: { kind: "pending", daysUntil: 1 } });
  assert.deepEqual(readAt(825, "2026-12-08T16:00:00.000Z"), { elo: 815, status: { kind: "active" } });
});

test("a new ranked game restarts the clock on its China calendar day", () => {
  const now = new Date("2026-12-09T04:00:00.000Z");
  assert.deepEqual(getInactivityStatus(815, lastPlayed, now), { kind: "active" });
  assert.deepEqual(getInactivityStatus(835, now, now), { kind: "pending", daysUntil: 8 });
});

test("the final partial deduction stops at the floor and further days cost no LP", () => {
  assert.deepEqual(readAt(615, "2026-12-08T16:00:00Z"), { elo: 605, status: { kind: "active" } });
  assert.deepEqual(readAt(615, "2026-12-09T16:00:00Z"), { elo: 600, status: { kind: "floor" } });
  assert.deepEqual(readAt(615, "2026-12-11T16:00:00Z"), { elo: 600, status: { kind: "floor" } });
});

test("ratings already at or below the floor have no upcoming inactivity loss", () => {
  for (const elo of [600, 575, 0, -15]) {
    assert.deepEqual(readAt(elo, "2026-12-01T15:59:59Z"), { elo, status: { kind: "floor" } });
    assert.deepEqual(readAt(elo, "2026-12-12T02:00:00Z"), { elo, status: { kind: "floor" } });
  }
});

test("a player with no ranked game in the selected ladder has no inactivity clock", () => {
  const now = new Date("2026-12-09T16:00:00Z");
  assert.deepEqual(getInactivityStatus(800, null, now), { kind: "unplayed" });
});
