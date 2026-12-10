import assert from "node:assert/strict";
import test from "node:test";
import type { Prisma } from "@prisma/client";
import sharp from "sharp";
import { getDirectoryAvatarThumbnails } from "../lib/player-directory-avatars";

type AvatarRow = { id: string; avatarUrl: string };
type Database = NonNullable<Parameters<typeof getDirectoryAvatarThumbnails>[1]>;
const fakeDatabase = (read: (query: Prisma.Sql) => AvatarRow[]) =>
  ({ $queryRaw: async (query: Prisma.Sql) => read(query) }) as Database;

test("directory avatars keep original framing and orientation, emitting only compact WebP", async () => {
  const source = await sharp({ create: { width: 160, height: 80, channels: 3, background: "#0755c9" } })
    .jpeg().withMetadata({ orientation: 6 }).toBuffer();
  const png = await sharp({ create: { width: 22, height: 22, channels: 4, background: { r: 2, g: 4, b: 8, alpha: .5 } } })
    .png().toBuffer();
  const database = fakeDatabase((query) => {
    assert.match(query.text, /SELECT id, "avatarUrl" FROM "AccountProfile"/);
    assert.match(query.text, /"accountStatus" = 'ACTIVE' AND "verificationStatus" = 'VERIFIED'/);
    assert.match(query.text, /octet_length\("avatarUrl"\) BETWEEN/);
    assert.deepEqual(query.values.slice(0, -2), ["portrait", "transparent", "damaged"]);
    return [
      { id: "portrait", avatarUrl: `data:image/jpeg;base64,${source.toString("base64")}` },
      { id: "transparent", avatarUrl: `data:image/png;base64,${png.toString("base64")}` },
      { id: "damaged", avatarUrl: "data:image/jpeg;base64,/9j/" },
    ];
  });

  const images = await getDirectoryAvatarThumbnails(["portrait", "transparent", "damaged", "portrait"], database);
  assert.deepEqual(Object.keys(images), ["portrait", "transparent"]);
  assert.match(images.portrait, /^data:image\/webp;base64,/);
  const portrait = await sharp(Buffer.from(images.portrait.split(",")[1], "base64")).metadata();
  assert.deepEqual([portrait.format, portrait.width, portrait.height, portrait.exif], ["webp", 40, 80, undefined]);
  const transparent = await sharp(Buffer.from(images.transparent.split(",")[1], "base64")).metadata();
  assert.deepEqual([transparent.width, transparent.height, transparent.hasAlpha], [22, 22, true]);
});

test("only first-party raster paths or decoded raster uploads can be returned", async () => {
  const sources = [
    "/lol/roles/top.png", "//other.test/p.png", "/api/redirect/photo.png", "/../photo.png",
    "/x%2f%2fy/p.png", "/photo.svg", "blob:https://example.test/photo",
    "https://other.test/profile.png", "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,PHN2Zy8+", "/\\other.test/photo.png",
  ];
  const ids = sources.map((_, i) => String(i));
  let reads = 0;
  const database = fakeDatabase((query) => {
    reads++;
    const idsLeft = query.values.slice(0, -2) as string[];
    assert.equal(query.values.at(-1), 4);
    return idsLeft.slice(0, 4).map(id => ({ id, avatarUrl: sources[Number(id)] }));
  });
  const images = await getDirectoryAvatarThumbnails(ids, database);
  assert.deepEqual(images, { "0": sources[0] });
  assert.equal(reads, 3);
  assert.deepEqual(await getDirectoryAvatarThumbnails([], database), {});
  assert.equal(reads, 3);
});
