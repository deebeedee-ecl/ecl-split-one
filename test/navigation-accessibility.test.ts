import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function source(relativePath: string) {
  return readFile(path.join(repositoryRoot, relativePath), "utf8");
}

test("public tournament navigation is an accessible disclosure", async () => {
  const [layout, menu, mobileMenu] = await Promise.all([
    source("app/(public)/layout.tsx"),
    source("components/PublicTournamentMenu.tsx"),
    source("components/MobileNav.tsx"),
  ]);

  assert.match(layout, /<PublicTournamentMenu links=\{competitiveLinks\} \/>/);
  assert.match(menu, /aria-expanded=\{open\}/);
  assert.match(menu, /aria-controls="public-tournament-links"/);
  assert.match(menu, /event\.key !== "Escape"/);
  assert.match(menu, /triggerRef\.current\?\.focus\(\)/);
  assert.match(menu, /document\.addEventListener\("pointerdown", closeOnOutsidePointer\)/);
  assert.match(menu, /onBlur=\{/);
  assert.match(menu, /openedByHoverRef\.current = true/);
  assert.match(menu, /if \(openedByHoverRef\.current\)/);
  assert.match(menu, /hidden=\{!open\}/);
  assert.match(mobileMenu, /aria-expanded=\{menuOpen\}/);
  assert.match(mobileMenu, /aria-expanded=\{competitiveOpen\}/);
  assert.match(mobileMenu, /tournamentTriggerRef\.current\?\.focus\(\)/);
  assert.match(mobileMenu, /menuTriggerRef\.current\?\.focus\(\)/);
  assert.match(mobileMenu, /document\.addEventListener\("pointerdown", closeOnOutsidePointer\)/);
});

test("player routes expose a prefetched loading boundary with reduced-motion support", async () => {
  const loading = await source("app/(hub)/hub/players/loading.tsx");

  assert.match(loading, /<HubShell/);
  assert.match(loading, /active="players"/);
  assert.match(loading, /aria-busy="true"/);
  assert.match(loading, /role="status"/);
  assert.match(loading, /motion-reduce:animate-none/);
});
