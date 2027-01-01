import type { AgentUsage, ModelCallObserver } from "@rakazo/adapter-kit";
import type { PrismaClient } from "@rakazo/db";
import { expect, it } from "vitest";
import { dailyUsageTokens, withDailyUsageLimit } from "./daily-usage-observer.js";

const unreported = { inputTokens: null, outputTokens: null };

it.each<[string, AgentUsage | null, number]>([
  ["a call that never started", null, 0],
  ["the provider's total", { ...unreported, totalTokens: 900, inputTokens: 5 }, 900],
  ["reported parts without a total", { inputTokens: 5, outputTokens: 6, cacheReadTokens: 7 }, 18],
  [
    "a request the provider refused",
    { ...unreported, countedTokens: { inputTokens: 5_000, outputTokens: 0 } },
    0,
  ],
  [
    "a call its user stopped",
    {
      ...unreported,
      countedTokens: {
        inputTokens: 5_000,
        outputTokens: 0,
        ifStopped: { inputTokens: 5_000, outputTokens: 20 },
      },
    },
    5_020,
  ],
])("counts %s", (_name, usage, tokens) => {
  expect(dailyUsageTokens(usage)).toBe(tokens);
});

it("leaves the calls of a person without a limit exactly as they were", async () => {
  const prisma = { userRestriction: { findUnique: async () => null } } as unknown as PrismaClient;
  const inner: ModelCallObserver = { beforeCall: () => "id", afterCall: () => undefined };
  expect(await withDailyUsageLimit(prisma, "user", inner)).toBe(inner);
  expect(await withDailyUsageLimit(prisma, "user")).toBeUndefined();
});

/** One counter row, with the refusal the database's own statement makes. */
function limited(limit: number, used = 0) {
  const row = { used };
  const prisma = {
    userRestriction: {
      findUnique: async () => ({ dailyTokenLimit: BigInt(limit), computerNetwork: "open" }),
    },
    userDailyUsage: { findUnique: async () => ({ tokens: BigInt(row.used) }) },
    $queryRaw: async (_sql: unknown, _user: string, _day: string, tokens: bigint) => {
      if (row.used >= limit) return [];
      row.used += Number(tokens);
      return [{}];
    },
    $executeRaw: async (_sql: unknown, change: bigint) => {
      row.used += Number(change);
      return 1;
    },
  } as unknown as PrismaClient;
  return { row, prisma };
}

const call = {
  provider: "test",
  modelId: "test",
  inputTokensEstimate: 100,
  maxOutputTokens: 200,
};

it("holds a call's expected tokens while it runs, then keeps what it used", async () => {
  const { row, prisma } = limited(1_000);
  const observer = (await withDailyUsageLimit(prisma, "user"))!;
  const id = await observer.beforeCall(call);
  expect(row.used).toBe(300);
  await observer.afterCall(id, { ...unreported, totalTokens: 40 });
  expect(row.used).toBe(40);
});

it("refuses a call before the provider or its credits are touched", async () => {
  const { prisma } = limited(100, 100);
  let reserved = 0;
  const observer = (await withDailyUsageLimit(prisma, "user", {
    beforeCall: () => String(++reserved),
    afterCall: () => undefined,
  }))!;
  await expect(observer.beforeCall(call)).rejects.toThrow(/Daily usage limit reached/);
  expect(reserved).toBe(0);
});

it("gives the tokens back when the credits refuse the call", async () => {
  const { row, prisma } = limited(1_000);
  const observer = (await withDailyUsageLimit(prisma, "user", {
    beforeCall: () => Promise.reject(new Error("no credits")),
    afterCall: () => undefined,
  }))!;
  await expect(observer.beforeCall(call)).rejects.toThrow("no credits");
  expect(row.used).toBe(0);
});
