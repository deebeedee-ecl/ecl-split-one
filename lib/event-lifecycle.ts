export type EventLifecycleState =
  | "active"
  | "registration-closed"
  | "completed"
  | "archived";

export type CommunityEvent = {
  id: string;
  name: string;
  shortName: string;
  lifecycle: EventLifecycleState;
  publicHref: string;
  hubHref: string;
  navigationLabel: string;
  hubDescription: string;
  summary: string;
  dates: {
    registrationOpens?: string;
    registrationDeadline?: string;
    draft?: string;
    begins: string;
    finals?: string;
  };
};

export const splitTwoEvent = {
  id: "split-ii-2026",
  name: "ECL Split II",
  shortName: "Split II",
  lifecycle: "completed",
  publicHref: "/split-ii",
  hubHref: "/hub/dashboard",
  navigationLabel: "Split II: Champions",
  hubDescription: "Split II: champions, results, bracket, and player stats.",
  summary: "BallBreakers are Split II champions / Final 3–1 vs Zero",
  dates: {
    registrationOpens: "17 October, 12:00 China time",
    draft: "23 October",
    begins: "24 October",
    finals: "29 November",
  },
} as const satisfies CommunityEvent;

export const worldCupEvent = {
  id: "world-cup-2026",
  name: "ECL World Cup",
  shortName: "World Cup",
  lifecycle: "archived",
  publicHref: "/tournaments/world-cup",
  hubHref: "/hub/world-cup/find-team",
  navigationLabel: "World Cup Archive",
  hubDescription: "Archived World Cup rosters and tournament records.",
  summary: "Completed national-roster tournament archive",
  dates: {
    registrationDeadline: "Sep 13th",
    begins: "Sep 18th",
  },
} as const satisfies CommunityEvent;

export const events = {
  splitTwo: splitTwoEvent,
  worldCup: worldCupEvent,
} as const;

// This is the single navigation/landing-page switch for the event currently
// featured by ECL. Historical events remain independently addressable.
export const featuredEvent = splitTwoEvent;

export function acceptsEventApplications(event: CommunityEvent) {
  return event.lifecycle === "active";
}

export function isEventArchive(event: CommunityEvent) {
  return event.lifecycle === "completed" || event.lifecycle === "archived";
}

export function eventLifecycleLabel(event: CommunityEvent) {
  switch (event.lifecycle) {
    case "active":
      return "Active event";
    case "registration-closed":
      return "Registration closed";
    case "completed":
      return "Completed tournament";
    case "archived":
      return "Tournament archive";
  }
}
