type ViewerRefreshFetcher = typeof fetch;

export type ViewerLzyumiRefreshResult =
  | { status: "hidden"; code: string }
  | { status: "ready" }
  | { status: "queued" | "refreshing"; jobId: string }
  | { status: "success"; jobId: string }
  | {
      status: "cooldown" | "unavailable" | "failure";
      code: string;
      retryAt: string | null;
      message: string;
    };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

async function readJson(response: Response) {
  try {
    return await response.json() as unknown;
  } catch {
    return null;
  }
}

function validDate(value: unknown) {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime())
    ? value
    : null;
}

function rejectedViewerRefresh(
  response: Response,
  value: unknown,
): ViewerLzyumiRefreshResult {
  const body = isRecord(value) ? value : {};
  const code = typeof body.code === "string" ? body.code : `HTTP_${response.status}`;
  const retryAt = validDate(body.retryAt);

  if (
    code === "REQUESTER_UNAVAILABLE" ||
    code === "REQUESTER_INELIGIBLE" ||
    code === "OWNER_PATH_REQUIRED" ||
    code === "TARGET_UNAVAILABLE" ||
    code === "IDENTITY_INCOMPLETE" ||
    code === "SNAPSHOT_FRESH"
  ) {
    return { status: "hidden", code };
  }

  if (
    code === "TARGET_COOLDOWN" ||
    code === "TARGET_BUDGET_EXHAUSTED" ||
    code === "REQUESTER_COOLDOWN" ||
    code === "REQUESTER_BUDGET_EXHAUSTED"
  ) {
    return {
      status: "cooldown",
      code,
      retryAt,
      message: retryAt
        ? "Refresh is on cooldown. Try again after the displayed time."
        : "Refresh is temporarily on cooldown. Try again later.",
    };
  }

  if (code === "VIEWER_REFRESH_UNAVAILABLE" || code === "QUEUE_FULL") {
    return {
      status: "unavailable",
      code,
      retryAt: null,
      message: "Scouting refresh is temporarily unavailable.",
    };
  }

  if (response.status === 401) {
    return {
      status: "failure",
      code: "UNAUTHENTICATED",
      retryAt: null,
      message: "Your session expired. Please log in again.",
    };
  }

  return {
    status: "failure",
    code,
    retryAt,
    message: "League data could not be refreshed. The previous snapshot was kept.",
  };
}

function activeViewerRefresh(value: Record<string, unknown>): ViewerLzyumiRefreshResult | null {
  if (
    (value.state !== "queued" && value.state !== "refreshing") ||
    typeof value.jobId !== "string" ||
    !value.jobId
  ) {
    return null;
  }
  return { status: value.state, jobId: value.jobId };
}

function acceptedViewerRefresh(
  value: unknown,
  expectedTargetProfileId: string,
): ViewerLzyumiRefreshResult {
  if (
    !isRecord(value) ||
    value.ok !== true ||
    value.targetProfileId !== expectedTargetProfileId
  ) {
    return {
      status: "failure",
      code: "INVALID_VIEWER_REFRESH_RESPONSE",
      retryAt: null,
      message: "The refresh status response was invalid. The previous snapshot was kept.",
    };
  }
  if (value.state === "ready") return { status: "ready" };

  const active = activeViewerRefresh(value);
  if (active) return active;

  if (
    value.state === "success" &&
    value.jobStatus === "COMPLETED" &&
    value.terminalCode === "SNAPSHOT_REPLACED" &&
    typeof value.jobId === "string" &&
    value.jobId
  ) {
    return { status: "success", jobId: value.jobId };
  }

  if (
    value.state === "unavailable" &&
    typeof value.terminalCode === "string"
  ) {
    return {
      status: "unavailable",
      code: value.terminalCode,
      retryAt: null,
      message: value.terminalCode === "PROVIDER_UNAVAILABLE"
        ? "ECL.GG could not update this profile. The previous snapshot was kept."
        : "This refresh could not replace the saved snapshot. The previous snapshot was kept.",
    };
  }

  return {
    status: "failure",
    code: "INVALID_VIEWER_REFRESH_RESPONSE",
    retryAt: null,
    message: "The refresh status response was invalid. The previous snapshot was kept.",
  };
}

export async function getViewerLzyumiRefreshState({
  targetProfileId,
  accessToken,
  jobId,
  fetcher = fetch,
  signal,
}: {
  targetProfileId: string;
  accessToken: string;
  jobId?: string;
  fetcher?: ViewerRefreshFetcher;
  signal?: AbortSignal;
}): Promise<ViewerLzyumiRefreshResult> {
  const search = new URLSearchParams({ targetProfileId });
  if (jobId) search.set("jobId", jobId);

  let response: Response;
  try {
    response = await fetcher(`/api/hub/lzyumi-viewer-refresh-jobs?${search}`, {
      cache: "no-store",
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    return {
      status: "failure",
      code: "STATUS_NETWORK_ERROR",
      retryAt: null,
      message: "Refresh status is temporarily unavailable. The previous snapshot was kept.",
    };
  }

  const body = await readJson(response);
  return response.ok
    ? acceptedViewerRefresh(body, targetProfileId)
    : rejectedViewerRefresh(response, body);
}

export async function startViewerLzyumiRefresh({
  targetProfileId,
  accessToken,
  fetcher = fetch,
}: {
  targetProfileId: string;
  accessToken: string;
  fetcher?: ViewerRefreshFetcher;
}): Promise<ViewerLzyumiRefreshResult> {
  let response: Response;
  try {
    response = await fetcher("/api/hub/lzyumi-viewer-refresh-jobs", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ targetProfileId }),
    });
  } catch {
    return {
      status: "failure",
      code: "ENQUEUE_NETWORK_ERROR",
      retryAt: null,
      message: "Scouting refresh could not be started. The previous snapshot was kept.",
    };
  }

  const body = await readJson(response);
  return response.ok
    ? acceptedViewerRefresh(body, targetProfileId)
    : rejectedViewerRefresh(response, body);
}
