import { ClientError } from "@rakazo/core";
import { clearAccountIdentity, ownedBillingAccounts, personalOrganizationIds } from "@rakazo/db";
import { accountLifecycleHooks } from "../auth/session-hooks.js";
import { afterSpaceDeparture } from "../spaces/space-departure.js";
import type { AccountStatusDeps } from "./account-status.js";

export function accountAdministration(deps: Parameters<typeof accountLifecycleHooks>[0]) {
  const { spaceDeletion, pushTokens, deviceSessions, events, billing } = deps;
  const { prisma, meetingCalendar } = spaceDeletion;
  const lifecycle = accountLifecycleHooks(deps);
  const status: AccountStatusDeps = {
    prisma,
    jobs: spaceDeletion.jobs,
    pushTokens,
    devices: deviceSessions,
    events,
    meetingCalendar,
    afterDeparture: (actor, departure) =>
      afterSpaceDeparture({ ...spaceDeletion, events }, actor, departure),
  };
  return {
    lifecycle,
    status,
    async remove(userId: string) {
      if (!billing) {
        const owned = new Set(await personalOrganizationIds(prisma, userId));
        const accounts = await ownedBillingAccounts(prisma, userId);
        if (accounts.some(({ organizationId }) => owned.has(organizationId)))
          throw new ClientError("CONFLICT", "Configure billing before deleting this account");
      }
      await lifecycle.beforeDeleteUser?.(userId);
      await prisma.$transaction(async (tx) => {
        await clearAccountIdentity(tx, userId);
        await tx.user.delete({ where: { id: userId, deactivatedAt: { not: null } } });
      });
      await lifecycle.afterDeleteUser?.(userId);
    },
  };
}

export type AccountAdministration = ReturnType<typeof accountAdministration>;
