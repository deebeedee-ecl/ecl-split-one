import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const repositoryRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const sourceRoots = ["app", "components", "lib"];
const sourceExtensions = new Set([".css", ".js", ".jsx", ".ts", ".tsx"]);

async function collectSourceFiles(relativeDirectory: string): Promise<string[]> {
  const directory = path.join(repositoryRoot, relativeDirectory);
  const entries = await readdir(directory, { withFileTypes: true });

  const nested = await Promise.all(
    entries.map(async (entry) => {
      const relativePath = path.join(relativeDirectory, entry.name);
      if (entry.isDirectory()) return collectSourceFiles(relativePath);
      return sourceExtensions.has(path.extname(entry.name)) ? [relativePath] : [];
    }),
  );

  return nested.flat();
}

test("production source has no runtime Google font dependency", async () => {
  const files = (await Promise.all(sourceRoots.map(collectSourceFiles))).flat();
  const forbidden = /fonts\.googleapis\.com|fonts\.gstatic\.com|next\/font\/google/;

  for (const file of files) {
    const source = await readFile(path.join(repositoryRoot, file), "utf8");
    assert.doesNotMatch(source, forbidden, file);
  }
});

test("every production font is pinned, self-hosted, and licensed", async () => {
  const [fontCss, packageJson, fontDocs] = await Promise.all([
    readFile(path.join(repositoryRoot, "app/fonts.css"), "utf8"),
    readFile(path.join(repositoryRoot, "package.json"), "utf8"),
    readFile(path.join(repositoryRoot, "docs/FONTS.md"), "utf8"),
  ]);
  const packageManifest = JSON.parse(packageJson) as {
    dependencies: Record<string, string>;
  };
  const expectedPackages = [
    "@fontsource-variable/geist",
    "@fontsource/poppins",
    "@fontsource/anton",
    "@fontsource/great-vibes",
  ];

  for (const packageName of expectedPackages) {
    assert.equal(packageManifest.dependencies[packageName], "5.3.1", packageName);
    assert.match(fontCss, new RegExp(packageName.replace("/", "\\/")), packageName);
    assert.match(fontDocs, new RegExp(packageName.replace("/", "\\/")), packageName);
  }

  assert.doesNotMatch(packageJson, /@fontsource\/teko/);
  assert.match(fontDocs, /SIL Open Font License 1\.1/);
  assert.match(fontCss, /font-display:\s*swap/g);
});
