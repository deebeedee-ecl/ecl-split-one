import { timingSafeEqual } from "node:crypto";

import { authorizeAdminRequest } from "@/lib/admin-session";

function clean(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

/**
 * Raw match evidence may enter through an authenticated admin session or one
 * of the established server-to-server worker credentials. Missing
 * configuration never opens the route.
 */
export async function hasPrivateEvidenceIngressAccess(request: Request) {
  const expectedSecrets = [
    process.env.ECL_REPORT_ENGINE_SECRET,
    process.env.ECL_JOB_SECRET,
    process.env.ECL_KOOK_BOT_SECRET,
  ].map(clean).filter(Boolean);
  const suppliedSecret = clean(
    request.headers.get("x-ecl-report-engine-secret") ??
    request.headers.get("x-ecl-job-secret") ??
    request.headers.get("x-ecl-kook-secret"),
  );

  if (suppliedSecret && expectedSecrets.some((secret) => safeEqual(secret, suppliedSecret))) {
    return true;
  }

  return (await authorizeAdminRequest(request, { mutation: true })).ok;
}
