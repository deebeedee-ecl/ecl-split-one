import { Prisma } from "@prisma/client";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";

// The profile uploader accepts up to 4 MiB before base64 encoding.
const maxAvatarBytes = 4 * 1024 * 1024;
const maxSourceLength = Math.ceil(maxAvatarBytes / 3) * 4 + 64;
const originalsPerRead = 4;
const thumbnailSize = 80;
const dataHeader = /^data:image\/(?:jpeg|jpg|png|webp|gif);base64,/i;
const localRaster = /^\/(?!api\/|_next\/)(?:[\w-]+\/)*[\w.-]+\.(?:png|jpe?g|webp|gif)$/i;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function isRaster(bytes: Buffer) {
  return bytes.subarray(0, 8).equals(pngSignature)
    || (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)
    || ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))
    || (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP");
}

async function thumbnail(source: string): Promise<string | null> {
  if (source.startsWith("/")) return source.length <= 1024 && localRaster.test(source) ? source : null;
  const header = dataHeader.exec(source);
  if (!header || source.length > maxSourceLength) return null;
  const bytes = Buffer.from(source.slice(header[0].length), "base64");
  if (bytes.length > maxAvatarBytes || !isRaster(bytes)) return null;

  try {
    const small = await sharp(bytes, { limitInputPixels: 64_000_000 })
      .autoOrient()
      .resize(thumbnailSize, thumbnailSize, { fit: "inside", withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer();
    return `data:image/webp;base64,${small.toString("base64")}`;
  } catch {
    // A damaged upload should leave this player's initials visible.
    return null;
  }
}

export async function getDirectoryAvatarThumbnails(
  profileIds: readonly string[],
  database: Pick<typeof prisma, "$queryRaw"> = prisma,
): Promise<Record<string, string>> {
  const remainingIds = new Set(profileIds);
  const images: Record<string, string> = {};

  // Bound the number of full-size uploads in memory. Empty avatars never cross the DB boundary.
  while (remainingIds.size) {
    const rows = await database.$queryRaw<{ id: string; avatarUrl: string }[]>(Prisma.sql`
      SELECT id, "avatarUrl" FROM "AccountProfile"
      WHERE id IN (${Prisma.join([...remainingIds])})
        AND "accountStatus" = 'ACTIVE' AND "verificationStatus" = 'VERIFIED'
        AND octet_length("avatarUrl") BETWEEN 1 AND ${maxSourceLength}
      ORDER BY id LIMIT ${originalsPerRead}
    `);
    for (const row of rows) {
      remainingIds.delete(row.id);
      const image = await thumbnail(row.avatarUrl);
      if (image) images[row.id] = image;
    }
    if (rows.length < originalsPerRead) break;
  }
  return images;
}
