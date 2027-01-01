import { randomUUID } from "node:crypto";
import { DAILY_USAGE_LIMIT_ERROR } from "@rakazo/core";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../database/client.js";
import { asSystem, runAsTenant } from "../database/row-security.js";
import {
  dailyUsageLimit,
  listUserRestrictions,
  reserveDailyUsage,
  saveUserRestrictions,
  settleDailyUsage,
  usageDay,
  userRestrictions,
} from "./user-restrictions.js";

const databaseUrl = process.env.DATABASE_URL;
const describePostgres = process.env.VERIFY_DATABASE && databaseUrl ? describe : describe.skip;

describePostgres("user restrictions (PostgreSQL)", () => {
  const db = databaseUrl ? createDb(databaseUrl, { poolMax: 12 }) : undefined;
  const users: string[] = [];

  afterAll(async () => {
    if (!db) return;
    await asSystem(db.prisma).user.deleteMany({ where: { id: { in: users } } });
    await db.prisma.$disconnect();
    await db.pool.end();
  });

  async function seedUser() {
    const id = randomUUID();
    users.push(id);
    await asSystem(db!.prisma).user.create({
      data: { id, name: "Limited", email: `${id}@example.test`, emailVerified: true },
    });
    return id;
  }
  const limit = (userId: string, dailyTokenLimit: number | null, now?: Date) =>
    saveUserRestrictions(db!.prisma, userId, { dailyTokenLimit, computerNetwork: "open" }, now);
  const usedToday = async (userId: string, now?: Date) =>
    (await listUserRestrictions(db!.prisma, [userId], now))(userId).tokensToday;

  it("limits nobody until an administrator does", async () => {
    const userId = await seedUser();
    expect(await userRestrictions(db!.prisma, userId)).toEqual({
      dailyTokenLimit: null,
      computerNetwork: "open",
    });
    expect(await dailyUsageLimit(db!.prisma, userId)).toBe("none");
    // A limit lifted while a run is going stops refusing its calls.
    await reserveDailyUsage(db!.prisma, userId, 5_000_000);
    await expect(reserveDailyUsage(db!.prisma, userId, 1)).resolves.toBe(usageDay());
  });

  it("starts a new day at 00:00 in Bangkok", async () => {
    const userId = await seedUser();
    const before = new Date("2027-03-15T16:59:59.999Z");
    const after = new Date("2027-03-15T17:00:00.000Z");
    expect([usageDay(before), usageDay(after)]).toEqual(["2027-03-15", "2027-03-16"]);
    await limit(userId, 100, before);
    const day = await reserveDailyUsage(db!.prisma, userId, 100, before);
    await expect(reserveDailyUsage(db!.prisma, userId, 1, before)).rejects.toThrow(
      DAILY_USAGE_LIMIT_ERROR,
    );
    expect(await dailyUsageLimit(db!.prisma, userId, before)).toBe("reached");
    expect(await dailyUsageLimit(db!.prisma, userId, after)).toBe("available");
    await reserveDailyUsage(db!.prisma, userId, 10, after);
    // A call that ends after midnight settles on the day it started.
    await settleDailyUsage(db!.prisma, userId, day, -60);
    expect(await usedToday(userId, before)).toBe(40);
    expect(await usedToday(userId, after)).toBe(10);
  });

  it("passes the limit by one call at most when many start together", async () => {
    const userId = await seedUser();
    await limit(userId, 1_000);
    const calls = await Promise.allSettled(
      Array.from({ length: 40 }, () => reserveDailyUsage(db!.prisma, userId, 150)),
    );
    // 6 calls hold 900, the seventh is accepted under the limit, and every other one is refused.
    expect(calls.filter((call) => call.status === "fulfilled")).toHaveLength(7);
    expect(await usedToday(userId)).toBe(1_050);
  });

  it("counts what was used earlier the same day when a limit is set", async () => {
    const userId = await seedUser();
    const now = new Date("2027-03-15T17:30:00.000Z");
    const record = (createdAt: string, totalTokens: number | null, inputTokens = 0) => ({
      userId,
      spaceId: "space",
      provider: "test",
      model: "test",
      totalTokens,
      inputTokens,
      createdAt: new Date(createdAt),
    });
    await asSystem(db!.prisma).usageRecord.createMany({
      data: [
        record("2027-03-15T16:59:00.000Z", 9_000),
        record("2027-03-15T17:01:00.000Z", 300),
        record("2027-03-15T17:02:00.000Z", null, 50),
      ],
    });
    expect(await usedToday(userId, now)).toBe(350);
    await limit(userId, 350, now);
    expect(await dailyUsageLimit(db!.prisma, userId, now)).toBe("reached");
    await limit(userId, 351, now);
    expect(await dailyUsageLimit(db!.prisma, userId, now)).toBe("available");
  });

  it("lets a person read only their own limits and change none, and enforces them there", async () => {
    const userId = await seedUser();
    const other = await seedUser();
    await limit(userId, 10);
    await limit(other, 10);
    await runAsTenant({ userId, spaceId: "space" }, async () => {
      const visible = await db!.prisma.userRestriction.findMany({ select: { userId: true } });
      expect(visible).toEqual([{ userId }]);
      const lifted = await db!.prisma.userRestriction.updateMany({
        data: { dailyTokenLimit: null },
      });
      expect(lifted.count).toBe(0);
      expect(await db!.prisma.userDailyUsage.deleteMany()).toEqual({ count: 0 });
      await reserveDailyUsage(db!.prisma, userId, 10);
      await expect(reserveDailyUsage(db!.prisma, userId, 1)).rejects.toThrow();
    });
  });

  it("reads a network this release does not know as the strictest one", async () => {
    const userId = await seedUser();
    await asSystem(db!.prisma).userRestriction.create({
      data: { userId, computerNetwork: "later-release" },
    });
    expect((await userRestrictions(db!.prisma, userId)).computerNetwork).toBe("offline");
  });
});
