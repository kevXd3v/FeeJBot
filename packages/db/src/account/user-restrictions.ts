import type { ComputerNetwork } from "@rakazo/contracts";
import { ComputerNetworkSchema } from "@rakazo/contracts";
import { ClientError, DAILY_USAGE_LIMIT_ERROR } from "@rakazo/core";
import type { Prisma, PrismaClient } from "../database/client.js";
import { currentDbContext, runAsSystem } from "../database/row-security.js";

/** What an account administrator allows one person. No row means no limits. */
type UserRestrictions = {
  dailyTokenLimit: number | null;
  computerNetwork: ComputerNetwork;
};

const DAY_MS = 86_400_000;
// The daily limit resets at 00:00 in Asia/Bangkok, which has no daylight saving time.
const BANGKOK_OFFSET_MS = 7 * 3_600_000;

class DailyUsageLimitError extends ClientError {
  constructor() {
    super("FORBIDDEN", DAILY_USAGE_LIMIT_ERROR, "DAILY_USAGE_LIMIT");
    this.name = "DailyUsageLimitError";
  }
}

/** The Bangkok calendar day a call counts against, such as "2027-03-15". */
export function usageDay(now = new Date()): string {
  return new Date(now.getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

function usageDayRange(now: Date) {
  const start = new Date(Date.parse(`${usageDay(now)}T00:00:00.000Z`) - BANGKOK_OFFSET_MS);
  return { gte: start, lt: new Date(start.getTime() + DAY_MS) };
}

/** A stored network this release cannot read is the strictest one, never an open one. */
function storedNetwork(value: string): ComputerNetwork {
  return ComputerNetworkSchema.safeParse(value).data ?? "offline";
}

/** A person's own run reads its limits as that person, which saves the switch to the system. */
function readLimits<T>(userId: string, read: () => Promise<T>): Promise<T> {
  const context = currentDbContext();
  if (context?.kind === "tenant" && context.userId === userId) return read();
  return runAsSystem("read the limits an administrator set for this person", read);
}

export async function userRestrictions(
  prisma: Pick<PrismaClient, "userRestriction">,
  userId: string,
): Promise<UserRestrictions> {
  // The generated client always has this model; the partial ones unit tests pass may not.
  if (!prisma.userRestriction) return { dailyTokenLimit: null, computerNetwork: "open" };
  const row = await readLimits(userId, async () =>
    prisma.userRestriction.findUnique({ where: { userId } }),
  );
  return {
    dailyTokenLimit: row?.dailyTokenLimit == null ? null : Number(row.dailyTokenLimit),
    computerNetwork: row ? storedNetwork(row.computerNetwork) : "open",
  };
}

export type DailyUsageState = "none" | "available" | "reached";

/** Whether the person has a daily limit, and whether today's is already used up. */
export async function dailyUsageLimit(
  prisma: Pick<PrismaClient, "userRestriction" | "userDailyUsage">,
  userId: string,
  now = new Date(),
): Promise<DailyUsageState> {
  const { dailyTokenLimit } = await userRestrictions(prisma, userId);
  if (dailyTokenLimit === null) return "none";
  const used = await readLimits(userId, async () =>
    prisma.userDailyUsage.findUnique({
      where: { userId_day: { userId, day: usageDay(now) } },
      select: { tokens: true },
    }),
  );
  return Number(used?.tokens ?? 0n) < dailyTokenLimit ? "available" : "reached";
}

/**
 * Count a call's expected tokens before it starts, or refuse it. One statement on one row, so
 * calls that start together see each other's: a day can pass its limit by the last accepted
 * call, never by every call in flight. Returns the day the call counts against.
 */
export async function reserveDailyUsage(
  prisma: Pick<PrismaClient, "$queryRaw">,
  userId: string,
  tokens: number,
  now = new Date(),
): Promise<string> {
  const day = usageDay(now);
  const counted = await runAsSystem(
    "count a model call against the daily limit",
    () =>
      prisma.$queryRaw<unknown[]>`
      INSERT INTO "user_daily_usage" ("userId", "day", "tokens")
      VALUES (${userId}, ${day}, ${BigInt(tokens)})
      ON CONFLICT ("userId", "day") DO UPDATE
        SET "tokens" = "user_daily_usage"."tokens" + excluded."tokens"
        WHERE "user_daily_usage"."tokens" < coalesce(
          (SELECT "dailyTokenLimit" FROM "user_restrictions" WHERE "userId" = ${userId}),
          9223372036854775807)
      RETURNING 1`,
  );
  if (counted.length === 0) throw new DailyUsageLimitError();
  return day;
}

/** Replace a call's expected tokens with what it used, on the day it started. */
export async function settleDailyUsage(
  prisma: Pick<PrismaClient, "$executeRaw">,
  userId: string,
  day: string,
  change: number,
): Promise<void> {
  if (change === 0) return;
  await runAsSystem(
    "settle a model call against the daily limit",
    () =>
      prisma.$executeRaw`
      UPDATE "user_daily_usage" SET "tokens" = greatest(0, "tokens" + ${BigInt(change)})
      WHERE "userId" = ${userId} AND "day" = ${day}`,
  );
}

async function recordedTokens(
  db: Pick<Prisma.TransactionClient, "$queryRaw">,
  userIds: string[],
  now: Date,
): Promise<Map<string, bigint>> {
  const { gte, lt } = usageDayRange(now);
  const rows = await db.$queryRaw<Array<{ userId: string; tokens: bigint }>>`
    SELECT "userId", sum(coalesce("totalTokens", coalesce("inputTokens", 0)
      + coalesce("outputTokens", 0) + coalesce("cacheReadTokens", 0)
      + coalesce("cacheWriteTokens", 0)))::bigint AS tokens
    FROM "usage_records"
    WHERE "userId" = ANY(${userIds}) AND "fundingSource" = 'customer'
      AND "createdAt" >= ${gte} AND "createdAt" < ${lt}
    GROUP BY "userId"`;
  return new Map(rows.map((row) => [row.userId, row.tokens]));
}

/**
 * A new limit counts what the person already used today, not only what follows. Returns the
 * network the person had before.
 */
export async function saveUserRestrictions(
  prisma: Pick<PrismaClient, "$transaction">,
  userId: string,
  input: UserRestrictions,
  now = new Date(),
): Promise<ComputerNetwork> {
  const data = {
    dailyTokenLimit: input.dailyTokenLimit === null ? null : BigInt(input.dailyTokenLimit),
    computerNetwork: input.computerNetwork,
  };
  return runAsSystem("save the limits an administrator set for a person", () =>
    prisma.$transaction(async (tx) => {
      const previous = await tx.userRestriction.findUnique({ where: { userId } });
      await tx.userRestriction.upsert({
        where: { userId },
        create: { userId, ...data },
        update: data,
      });
      const network = previous ? storedNetwork(previous.computerNetwork) : "open";
      if (data.dailyTokenLimit === null || previous?.dailyTokenLimit != null) return network;
      const tokens = (await recordedTokens(tx, [userId], now)).get(userId) ?? 0n;
      await tx.$executeRaw`
        INSERT INTO "user_daily_usage" ("userId", "day", "tokens")
        VALUES (${userId}, ${usageDay(now)}, ${tokens})
        ON CONFLICT ("userId", "day") DO UPDATE
          SET "tokens" = greatest("user_daily_usage"."tokens", excluded."tokens")`;
      return network;
    }),
  );
}

/** Limits and today's tokens for a page of accounts. The caller has checked who is asking. */
export async function listUserRestrictions(
  prisma: Pick<PrismaClient, "userRestriction" | "userDailyUsage" | "$queryRaw">,
  userIds: string[],
  now = new Date(),
): Promise<(userId: string) => UserRestrictions & { tokensToday: number }> {
  const [rows, counted, recorded] = await runAsSystem("list limits for an administrator", () =>
    Promise.all([
      prisma.userRestriction.findMany({ where: { userId: { in: userIds } } }),
      prisma.userDailyUsage.findMany({ where: { userId: { in: userIds }, day: usageDay(now) } }),
      recordedTokens(prisma, userIds, now),
    ]),
  );
  const limits = new Map(rows.map((row) => [row.userId, row]));
  const used = new Map(counted.map((row) => [row.userId, row.tokens]));
  return (userId) => {
    const row = limits.get(userId);
    const limited = row?.dailyTokenLimit != null;
    // Under a limit, show the count that decides; it also holds calls still running.
    const tokens = (limited ? used.get(userId) : undefined) ?? recorded.get(userId) ?? 0n;
    return {
      dailyTokenLimit: limited ? Number(row.dailyTokenLimit) : null,
      computerNetwork: row ? storedNetwork(row.computerNetwork) : "open",
      tokensToday: Number(tokens),
    };
  };
}
