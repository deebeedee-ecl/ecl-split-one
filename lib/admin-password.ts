import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";
const FORMAT = "scrypt";
const COST = 16_384;
const BLOCK_SIZE = 8;
const PARALLELIZATION = 1;
const KEY_LENGTH = 32;
const MAX_MEMORY = 64 * 1024 * 1024;

type ParsedHash = {
  cost: number;
  blockSize: number;
  parallelization: number;
  salt: Buffer;
  expected: Buffer;
};

function derivePassword(password: string, salt: Buffer, length: number, parsed?: ParsedHash) {
  return new Promise<Buffer>((resolve, reject) => {
    scryptCallback(
      password,
      salt,
      length,
      {
        N: parsed?.cost ?? COST,
        r: parsed?.blockSize ?? BLOCK_SIZE,
        p: parsed?.parallelization ?? PARALLELIZATION,
        maxmem: MAX_MEMORY,
      },
      (error, derived) => {
        if (error) reject(error);
        else resolve(derived);
      },
    );
  });
}

function parsePasswordHash(value: string): ParsedHash | null {
  const [format, rawCost, rawBlockSize, rawParallelization, rawSalt, rawExpected, ...extra] =
    value.split("$");
  if (format !== FORMAT || extra.length > 0) return null;

  const cost = Number(rawCost);
  const blockSize = Number(rawBlockSize);
  const parallelization = Number(rawParallelization);
  if (
    cost !== COST ||
    blockSize !== BLOCK_SIZE ||
    parallelization !== PARALLELIZATION ||
    !/^[A-Za-z0-9_-]{22}$/u.test(rawSalt ?? "") ||
    !/^[A-Za-z0-9_-]{43}$/u.test(rawExpected ?? "")
  ) {
    return null;
  }

  try {
    const salt = Buffer.from(rawSalt, "base64url");
    const expected = Buffer.from(rawExpected, "base64url");
    return salt.length === 16 && expected.length === KEY_LENGTH
      ? { cost, blockSize, parallelization, salt, expected }
      : null;
  } catch {
    return null;
  }
}

export function isAdminPasswordHash(value: string) {
  return parsePasswordHash(value) !== null;
}

export async function hashAdminPassword(password: string, salt = randomBytes(16)) {
  if (password.length < 16 || password.length > 1024) {
    throw new Error("Admin passwords must contain between 16 and 1024 characters.");
  }
  if (salt.length !== 16) throw new Error("Admin password salts must be 16 bytes.");

  const derived = await derivePassword(password, salt, KEY_LENGTH);

  return [
    FORMAT,
    COST,
    BLOCK_SIZE,
    PARALLELIZATION,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");
}

export async function verifyAdminPassword(password: string, encodedHash: string) {
  const parsed = parsePasswordHash(encodedHash);
  if (!parsed || password.length > 1024) return false;

  const actual = await derivePassword(password, parsed.salt, parsed.expected.length, parsed);

  return actual.length === parsed.expected.length && timingSafeEqual(actual, parsed.expected);
}
