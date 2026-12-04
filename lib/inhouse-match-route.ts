export type RoutableInhouseMatch = {
  id: string;
  routeId?: string;
};

function decodeRouteSegment(value: string) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function legacyInhouseMatchSlug(label: string) {
  return label
    .toLowerCase()
    .replace(/#/g, "")
    .replace(/\s*-\s*/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");
}

export function inhouseMatchSlug(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function inhouseMatchHref(match: RoutableInhouseMatch) {
  const segment = match.routeId || inhouseMatchSlug(match.id);
  return `/hub/inhouses/${encodeURIComponent(segment)}`;
}

export function findInhouseMatchByRoute<T extends RoutableInhouseMatch>(
  routeSegment: string,
  matches: T[],
) {
  const decodedSegment = decodeRouteSegment(routeSegment).toLowerCase();
  return matches.find((match) =>
    match.routeId?.toLowerCase() === decodedSegment
    || inhouseMatchSlug(match.id) === decodedSegment
    || legacyInhouseMatchSlug(match.id) === decodedSegment
  );
}
