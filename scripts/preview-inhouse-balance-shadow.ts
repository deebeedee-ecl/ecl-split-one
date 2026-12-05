import { readFile } from "node:fs/promises";
import {
  previewInhouseBalanceShadow,
  type InhouseBalanceCandidate,
  type InhouseBalanceResult,
  type InhouseBalanceShadowConfigOverrides,
} from "../lib/inhouse-balance-shadow";

function inputPath(args: string[]) {
  const inline = args.find((arg) => arg.startsWith("--input="))?.slice("--input=".length);
  const index = args.indexOf("--input");
  return inline || (index >= 0 ? args[index + 1] : null);
}

function teamProjection(result: InhouseBalanceResult) {
  const project = (team: InhouseBalanceResult["blueTeam"]) => ({
    leaderboardLpTotal: team.leaderboardLpTotal,
    balanceRatingTotal: team.balanceRatingTotal,
    apexCount: team.apexCount,
    players: team.players.map((player) => ({
      id: player.id,
      displayName: player.displayName,
      leaderboardLp: player.leaderboardLp,
      inhouseSkillRating: player.inhouseSkillRating,
      inhouseSkillGames: player.inhouseSkillGames,
      balanceRating: player.balanceRating,
      apexTier: player.apexTier,
      apex: player.apex,
      priorAdjustment: player.priorAdjustment,
      priorWeight: player.priorWeight,
      priorCalibrationId: player.priorCalibrationId,
      reasons: player.reasons,
    })),
  });
  return { metrics: result.metrics, blueTeam: project(result.blueTeam), redTeam: project(result.redTeam) };
}

async function main() {
  const file = inputPath(process.argv.slice(2));
  if (!file) {
    throw new Error("Usage: npm run balance:preview -- --input=.tmp/inhouse-balance.json");
  }
  const input = JSON.parse(await readFile(file, "utf8")) as {
    asOf?: string;
    config?: InhouseBalanceShadowConfigOverrides;
    players?: InhouseBalanceCandidate[];
  };
  if (!Array.isArray(input.players)) throw new Error("Input must contain a players array.");
  const now = input.asOf ? new Date(input.asOf) : new Date();
  if (!Number.isFinite(now.getTime())) throw new Error("asOf must be an ISO timestamp when supplied.");

  const comparison = previewInhouseBalanceShadow(input.players, { now, config: input.config });
  process.stdout.write(`${JSON.stringify({
    mode: "READ_ONLY_SHADOW_PREVIEW",
    asOf: now.toISOString(),
    currentLpOnly: teamProjection(comparison.currentLpOnly),
    proposedShadow: teamProjection(comparison.proposedShadow),
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
