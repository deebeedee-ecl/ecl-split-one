import { NextResponse } from "next/server";
import { adminAuthorizationFailure, authorizeAdminRequest } from "@/lib/admin-session";
import {
  defaultEloRuleConfig,
  getEloRuleConfig,
  resetEloRuleConfig,
  setEloRuleConfig,
  type EloRuleConfig,
} from "@/lib/elo-rule-config";

export const dynamic = "force-dynamic";

type EloConfigBody = Partial<EloRuleConfig> & { reset?: boolean };

export async function GET(request: Request) {
  const authorization = await authorizeAdminRequest(request);
  if (!authorization.ok) return adminAuthorizationFailure(authorization);

  return NextResponse.json({
    config: getEloRuleConfig(),
    defaults: defaultEloRuleConfig,
  });
}

export async function PATCH(request: Request) {
  const authorization = await authorizeAdminRequest(request, { mutation: true });
  if (!authorization.ok) return adminAuthorizationFailure(authorization);

  const body = (await request.json().catch(() => null)) as EloConfigBody | null;

  if (!body) {
    return NextResponse.json({ error: "Invalid payload." }, { status: 400 });
  }

  const next = body.reset ? resetEloRuleConfig() : setEloRuleConfig(body);

  return NextResponse.json({
    config: next,
    defaults: defaultEloRuleConfig,
  });
}
