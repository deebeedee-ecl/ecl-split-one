import { getAccountFromRequest } from "@/lib/account-auth";
import { prisma } from "@/lib/prisma";
import { createRegistrationHandlers } from "@/lib/tournaments/registration-http";
import { acceptsEventApplications, splitTwoEvent } from "@/lib/event-lifecycle";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const handlers = createRegistrationHandlers(prisma, getAccountFromRequest);
export const GET = handlers.GET;

export async function POST(request: Request) {
  if (!acceptsEventApplications(splitTwoEvent)) {
    return Response.json(
      { error: `${splitTwoEvent.name} registration is closed.` },
      { status: 409, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  return handlers.POST(request);
}
