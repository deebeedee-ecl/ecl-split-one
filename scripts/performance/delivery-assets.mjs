#!/usr/bin/env node

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const DELIVERY_ASSET_LIMITS = Object.freeze({
  publicTotal: 65 * 1024 * 1024,
  "public/videos/winter-cup.mp4": 8 * 1024 * 1024,
  "public/ecl-earth.mp4": 9 * 1024 * 1024,
  "public/videos/hub-hero-2.mp4": 2.5 * 1024 * 1024,
  "public/videos/login-hero.mp4": 1.1 * 1024 * 1024,
  "public/split-ii-champ-select.mp3": 21 * 1024 * 1024,
  "public/ecl-logo.png": 32 * 1024,
});

const POSTERS = [
  "public/posters/winter-cup.jpg",
  "public/posters/ecl-earth.jpg",
  "public/posters/hub-hero.jpg",
  "public/posters/login-hero.jpg",
];

const RETIRED_ASSETS = [
  "components/SplashVideo.tsx",
  "public/video/Hype.mp4",
  "public/hub-hero-bg.mp4",
  "public/videos/mf-hero.mp4",
  "public/worlds-2022-champ-select-bitten-bullet.mp3",
  "public/logos/winter-cup/BBB.jpg",
  "public/logos/winter-cup/BTDT.jpg",
  "public/logos/winter-cup/HPC.png",
  "public/logos/winter-cup/KD.jpg",
  "public/logos/winter-cup/SK.png",
  "public/logos/winter-cup/SLW.png",
];

export async function auditDeliveryAssets(root = process.cwd()) {
  const checks = [];
  const publicTotal = await directoryBytes(path.join(root, "public"));
  checks.push(maxCheck("public static assets", publicTotal, DELIVERY_ASSET_LIMITS.publicTotal));

  for (const [relativePath, ceiling] of Object.entries(DELIVERY_ASSET_LIMITS)) {
    if (relativePath === "publicTotal") continue;
    checks.push(maxCheck(relativePath, await fileBytes(root, relativePath), ceiling));
  }

  for (const relativePath of POSTERS) {
    checks.push(maxCheck(relativePath, await fileBytes(root, relativePath), 150 * 1024));
  }

  for (const relativePath of RETIRED_ASSETS) {
    checks.push({
      name: `${relativePath} remains retired`,
      status: await exists(path.join(root, relativePath)) ? "fail" : "pass",
    });
  }

  const audio = await source(root, "app/(public)/split-ii/DashboardAudio.tsx");
  checks.push(booleanCheck("Split II audio is opt-in", audio.includes('preload="none"') && !audio.includes("useEffect")));

  const splitOne = await source(root, "app/(public)/tournaments/split-one/page.tsx");
  checks.push(booleanCheck("Split One has no broken video request", !splitOne.includes("split-one.mp4")));

  const posterContracts = [
    ["app/(public)/hub/HubInteractive.tsx", "/posters/hub-hero.jpg"],
    ["components/account/AuthMediaPanel.tsx", "/posters/login-hero.jpg"],
    ["app/(public)/tournaments/world-cup/page.tsx", "/posters/ecl-earth.jpg"],
    ["app/(public)/tournaments/winter-cup/page.tsx", "/posters/winter-cup.jpg"],
  ];
  for (const [relativePath, poster] of posterContracts) {
    checks.push(booleanCheck(`${relativePath} has a poster`, (await source(root, relativePath)).includes(`poster="${poster}"`)));
  }

  const authMedia = await source(root, "components/account/AuthMediaPanel.tsx");
  checks.push(booleanCheck("Authentication video waits until visible", authMedia.includes("new IntersectionObserver") && authMedia.includes("{visible && (")));

  const dashboard = await source(root, "app/(hub)/hub/_components/HubDashboardSplitTwo.tsx");
  checks.push(booleanCheck("Dashboard archive waits for authenticated access", dashboard.includes("dynamic(") && dashboard.includes('status !== "authenticated"')));

  const profile = await source(root, "components/account/PlayerProfileView.tsx");
  checks.push(booleanCheck("Profile radar waits for viewport proximity", profile.includes("new IntersectionObserver") && profile.includes('import("./ProfilePerformanceRadar")')));
  checks.push(booleanCheck(
    "Profile refresh workflows load only when needed",
    profile.includes('import("./player-profile-live-refresh")') &&
      profile.includes('import("./manual-lzyumi-refresh")') &&
      profile.includes('import("./viewer-lzyumi-refresh")') &&
      !profile.includes('from "@/lib/lzyumi-browser-contract"') &&
      !profile.includes('from "@/lib/lzyumi-browser-identity"'),
  ));

  const inhouseRecent = await source(root, "app/(hub)/hub/inhouses/InhouseMatchHistoryClient.tsx");
  const inhouseViews = await source(root, "app/(hub)/hub/inhouses/InhouseMatchViews.tsx");
  const inhouseArchivePage = await source(root, "app/(hub)/hub/inhouses/archive/page.tsx");
  const inhouseDetailPage = await source(root, "app/(hub)/hub/inhouses/[matchId]/page.tsx");
  checks.push(booleanCheck(
    "Inhouse archive and detail stay outside the interactive client boundary",
    inhouseRecent.startsWith('"use client"') &&
      inhouseRecent.includes('from "./InhouseMatchViews"') &&
      !inhouseViews.startsWith('"use client"') &&
      inhouseArchivePage.includes('from "../InhouseMatchViews"') &&
      inhouseDetailPage.includes('from "../InhouseMatchViews"') &&
      !inhouseViews.includes("GoldDiffChart"),
  ));

  return {
    ok: checks.every((check) => check.status === "pass"),
    publicTotal,
    checks,
  };
}

async function directoryBytes(directory) {
  let total = 0;
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const target = path.join(directory, entry.name);
    total += entry.isDirectory() ? await directoryBytes(target) : (await stat(target)).size;
  }
  return total;
}

async function fileBytes(root, relativePath) {
  try {
    return (await stat(path.join(root, relativePath))).size;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

async function source(root, relativePath) {
  return readFile(path.join(root, relativePath), "utf8");
}

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch {
    return false;
  }
}

function maxCheck(name, measuredBytes, ceilingBytes) {
  return {
    name,
    measuredBytes: Number.isFinite(measuredBytes) ? measuredBytes : null,
    ceilingBytes,
    status: measuredBytes <= ceilingBytes ? "pass" : "fail",
  };
}

function booleanCheck(name, passed) {
  return { name, status: passed ? "pass" : "fail" };
}

async function main() {
  const report = await auditDeliveryAssets();
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main();
}
