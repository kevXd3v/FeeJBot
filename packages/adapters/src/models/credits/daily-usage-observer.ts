import { randomUUID } from "node:crypto";
import type { AgentUsage, ModelCallObserver } from "@rakazo/adapter-kit";
import type { DailyUsageState, PrismaClient } from "@rakazo/db";
import { dailyUsageLimit, reserveDailyUsage, settleDailyUsage } from "@rakazo/db";
import { bestEffort } from "@rakazo/logging";

// Models declare outputs far above what a call usually writes. Holding all of it would refuse
// calls that fit, so a running call holds its input and this much output.
const EXPECTED_OUTPUT_TOKENS = 8_192;

/** Tokens a finished call used, on the provider's report when there is one. */
export function dailyUsageTokens(usage: AgentUsage | null): number {
  if (!usage || usage.usageSource === "not-started") return 0;
  if (usage.totalTokens != null) return usage.totalTokens;
  const reported =
    (usage.inputTokens ?? 0) +
    (usage.outputTokens ?? 0) +
    (usage.cacheReadTokens ?? 0) +
    (usage.cacheWriteTokens ?? 0);
  if (reported > 0) return reported;
  // Unreported: our own count. A refused or failed request that wrote nothing is free, but
  // stopping a call never is.
  const counted = usage.countedTokens?.ifStopped ?? usage.countedTokens;
  if (!counted || (!usage.countedTokens?.ifStopped && counted.outputTokens === 0)) return 0;
  return counted.inputTokens + counted.outputTokens;
}

/**
 * Hold every model call to the person's daily limit, whoever pays for the model. Without a limit
 * the call keeps exactly the observer it had.
 */
export async function withDailyUsageLimit(
  prisma: PrismaClient,
  userId: string,
  inner?: ModelCallObserver,
  /** The answer a caller already has. */
  known?: DailyUsageState,
): Promise<ModelCallObserver | undefined> {
  if ((known ?? (await dailyUsageLimit(prisma, userId))) === "none") return inner;
  const held = new Map<string, { day: string; tokens: number }>();
  const settle = async (hold: { day: string; tokens: number }, used: number) => {
    // A hold that cannot be settled stays counted, which never lets the day run over.
    await bestEffort(
      "settle daily usage",
      settleDailyUsage(prisma, userId, hold.day, used - hold.tokens),
    );
  };
  return {
    beforeCall: async (call) => {
      const tokens = Math.ceil(
        call.inputTokensEstimate +
          Math.min(call.maxOutputTokens ?? EXPECTED_OUTPUT_TOKENS, EXPECTED_OUTPUT_TOKENS),
      );
      const hold = { day: await reserveDailyUsage(prisma, userId, tokens), tokens };
      try {
        const id = (await inner?.beforeCall(call)) ?? randomUUID();
        held.set(id, hold);
        return id;
      } catch (error) {
        await settle(hold, 0);
        throw error;
      }
    },
    afterCall: async (id, usage) => {
      const hold = held.get(id);
      held.delete(id);
      if (hold) await settle(hold, dailyUsageTokens(usage));
      return (await inner?.afterCall(id, usage)) ?? undefined;
    },
    ...(inner?.onRequestId
      ? { onRequestId: (id: string, requestId: string) => inner.onRequestId!(id, requestId) }
      : {}),
  };
}
