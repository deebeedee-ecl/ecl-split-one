import type { Prisma } from "@prisma/client";

export function ownerRefreshProfileWhere(
  accountId: string,
  targetProfileId: string | null,
): Prisma.AccountProfileWhereInput {
  return targetProfileId
    ? {
        id: targetProfileId,
        userId: accountId,
        verificationStatus: "VERIFIED",
        accountStatus: "ACTIVE",
      }
    : { userId: accountId };
}
