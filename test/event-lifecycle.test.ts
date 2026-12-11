import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  acceptsEventApplications,
  eventLifecycleLabel,
  featuredEvent,
  isEventArchive,
  splitTwoEvent,
  worldCupEvent,
  type CommunityEvent,
} from "../lib/event-lifecycle";
import { POST as createTeam } from "../app/api/team/route";
import { POST as createFreeAgent } from "../app/api/free-agent/route";
import { PATCH as decideWorldCupApplication } from "../app/api/world-cup/applications/[id]/route";
import { POST as createSplitTwoRegistration } from "../app/api/tournaments/split-ii/registration/route";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function source(relativePath: string) {
  return readFile(path.join(repositoryRoot, relativePath), "utf8");
}

test("event catalog identifies the featured completed event and archived World Cup", () => {
  assert.equal(featuredEvent, splitTwoEvent);
  assert.equal(featuredEvent.lifecycle, "completed");
  assert.equal(worldCupEvent.lifecycle, "archived");
  assert.equal(isEventArchive(featuredEvent), true);
  assert.equal(isEventArchive(worldCupEvent), true);
  assert.equal(acceptsEventApplications(worldCupEvent), false);
  assert.equal(eventLifecycleLabel(worldCupEvent), "Tournament archive");

  const futureActiveEvent: CommunityEvent = {
    ...worldCupEvent,
    lifecycle: "active",
  };
  assert.equal(acceptsEventApplications(futureActiveEvent), true);
  assert.equal(isEventArchive(futureActiveEvent), false);
});

test("archived World Cup write shapes fail closed before authentication or database access", async () => {
  const teamResponse = await createTeam(
    new Request("http://localhost/api/team", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ eventId: worldCupEvent.id, countryCode: "CN" }),
    }),
  );
  assert.equal(teamResponse.status, 409);
  assert.match((await teamResponse.json()).error, /registration is closed/i);

  const applicationResponse = await createFreeAgent(
    new Request("http://localhost/api/free-agent", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ notes: "World Cup Team Application" }),
    }),
  );
  assert.equal(applicationResponse.status, 409);
  assert.match((await applicationResponse.json()).error, /applications are closed/i);

  const decisionResponse = await decideWorldCupApplication(
    new Request("http://localhost/api/world-cup/applications/example", { method: "PATCH" }),
    { params: Promise.resolve({ id: "example" }) },
  );
  assert.equal(decisionResponse.status, 409);
  assert.match((await decisionResponse.json()).error, /captain decisions are closed/i);

  const splitTwoResponse = await createSplitTwoRegistration(
    new Request("http://localhost/api/tournaments/split-ii/registration", { method: "POST" }),
  );
  assert.equal(splitTwoResponse.status, 409);
  assert.match((await splitTwoResponse.json()).error, /registration is closed/i);
});

test("navigation reads the featured event and archived mutation pages redirect", async () => {
  const [publicLayout, hubShell, home, hubIntro, applyPage, createPage] = await Promise.all([
    source("app/(public)/layout.tsx"),
    source("app/(hub)/hub/_components/HubPersistentShell.tsx"),
    source("app/(public)/page.tsx"),
    source("app/(public)/hub/HubInteractive.tsx"),
    source("app/(hub)/hub/world-cup/apply/page.tsx"),
    source("app/(hub)/hub/world-cup/create-team/page.tsx"),
  ]);

  for (const content of [publicLayout, hubShell, home, hubIntro]) {
    assert.match(content, /featuredEvent/);
  }
  for (const content of [applyPage, createPage]) {
    assert.match(content, /redirect\(worldCupEvent\.publicHref\)/);
    assert.doesNotMatch(content, /<form|fetch\(/);
  }
});

test("direct World Cup Hub surfaces are labeled read-only without stale calls to action", async () => {
  const paths = [
    "app/(hub)/hub/world-cup/find-team/page.tsx",
    "app/(hub)/hub/world-cup/fixtures/page.tsx",
    "app/(hub)/hub/world-cup/standings/page.tsx",
    "app/(hub)/hub/world-cup/players/page.tsx",
    "app/(hub)/hub/world-cup/my/page.tsx",
    "app/(hub)/hub/world-cup/team/[teamId]/page.tsx",
  ];
  const contents = await Promise.all(paths.map(source));

  for (const content of contents) {
    assert.match(content, /WorldCupArchiveNotice/);
    assert.doesNotMatch(content, /href="\/hub\/world-cup\/(apply|create-team)/);
    assert.doesNotMatch(content, /bracket opens Sep 18th|before the bracket begins on Sep 18th/i);
  }

  const combined = contents.join("\n");
  assert.doesNotMatch(combined, />\s*Apply For Team\s*</);
  assert.doesNotMatch(combined, />\s*Create Team\s*</);
  assert.doesNotMatch(combined, /CaptainApplicationsPanel/);
});

test("canonical docs define the event switch and archive contract", async () => {
  const [product, walkthrough, architecture, runbook] = await Promise.all([
    source("docs/PRODUCT.md"),
    source("docs/UI_WALKTHROUGH.md"),
    source("docs/ARCHITECTURE.md"),
    source("docs/RUNBOOK.md"),
  ]);

  assert.match(product, /featured event/i);
  assert.match(walkthrough, /World Cup Hub routes are read-only archive surfaces/i);
  assert.match(architecture, /lib\/event-lifecycle\.ts/);
  assert.match(runbook, /Switch the featured community event/);
});
