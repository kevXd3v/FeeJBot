import type { ComputerNetwork } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { expect, it } from "vitest";
import { computerWithinNetworkLimit } from "./computer-network.js";

const limits: Record<string, ComputerNetwork> = {
  open: "open",
  isolated: "isolated",
  offline: "offline",
};

async function mayUse(ownerId: string, personId: string) {
  const prisma = {
    computer: { findUniqueOrThrow: async () => ({ id: "computer", userId: ownerId }) },
    userRestriction: {
      findUnique: async ({ where }: { where: { userId: string } }) => ({
        dailyTokenLimit: null,
        computerNetwork: limits[where.userId.split("-")[0]!],
      }),
    },
  } as unknown as PrismaClient;
  return computerWithinNetworkLimit(prisma, "computer", personId).then(
    () => true,
    () => false,
  );
}

it("keeps a limited person off a computer with a wider network than theirs", async () => {
  expect(await mayUse("open-owner", "offline-member")).toBe(false);
  expect(await mayUse("isolated-owner", "offline-member")).toBe(false);
  expect(await mayUse("open-owner", "isolated-member")).toBe(false);

  expect(await mayUse("offline-owner", "offline-member")).toBe(true);
  expect(await mayUse("offline-owner", "open-member")).toBe(true);
  expect(await mayUse("offline-self", "offline-self")).toBe(true);
});
