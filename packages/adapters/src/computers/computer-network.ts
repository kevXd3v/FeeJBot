import { randomUUID } from "node:crypto";
import type { AdapterContext, ComputerRef, SandboxProvider } from "@rakazo/adapter-kit";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type { ComputerNetwork } from "@rakazo/contracts";
import {
  ClientError,
  COMPUTER_NETWORK_LIMIT_ERROR,
  COMPUTER_NETWORK_UNSUPPORTED_ERROR,
} from "@rakazo/core";
import type { Computer, PrismaClient } from "@rakazo/db";
import { runAsSystem, userRestrictions } from "@rakazo/db";
import { getLogger } from "@rakazo/logging";
import { sandboxKindCapabilities } from "./sandbox/sandbox-kind-capabilities.js";

/** A refusal, not a failed machine: starting the computer again cannot help. */
export class ComputerNetworkLimitError extends ClientError {
  constructor(message: string) {
    super("FORBIDDEN", message);
    this.name = "ComputerNetworkLimitError";
  }
}

export class ComputerNetworkUnsupportedError extends ComputerNetworkLimitError {
  constructor() {
    super(COMPUTER_NETWORK_UNSUPPORTED_ERROR);
  }
}

const REACH: Record<ComputerNetwork, number> = { offline: 0, isolated: 1, open: 2 };

/**
 * A shared Space's bots use its owner's computer, whose network follows the owner. A person held
 * to a narrower one may not work through it, or the limit would end at the next shared Space.
 */
export async function assertComputerWithinNetworkLimit(
  prisma: PrismaClient,
  ownerId: string,
  personId: string,
): Promise<void> {
  if (ownerId === personId) return;
  const person = await userRestrictions(prisma, personId);
  if (person.computerNetwork === "open") return;
  const owner = await userRestrictions(prisma, ownerId);
  if (REACH[owner.computerNetwork] > REACH[person.computerNetwork])
    throw new ComputerNetworkLimitError(COMPUTER_NETWORK_LIMIT_ERROR);
}

/** The stored computer, once the person working on it may use its network. */
export async function computerWithinNetworkLimit(
  prisma: PrismaClient,
  id: string,
  personId: string,
): Promise<Computer> {
  const computer = await prisma.computer.findUniqueOrThrow({ where: { id } });
  await assertComputerWithinNetworkLimit(prisma, computer.userId, personId);
  return computer;
}

/** Where a computer may connect: what an administrator allows the person who owns it. */
async function allowedComputerNetwork(
  deps: { prisma: PrismaClient; sandbox: SandboxProvider },
  computer: { userId: string; homeKey: string },
): Promise<ComputerNetwork> {
  const { computerNetwork } = await userRestrictions(deps.prisma, computer.userId);
  if (computerNetwork === "open") return computerNetwork;
  const kind = (await deps.sandbox.provisionKind?.(computer.homeKey)) ?? deps.sandbox.describe().id;
  if (!deps.sandbox.setNetwork || !sandboxKindCapabilities(kind).limitsNetwork)
    throw new ComputerNetworkUnsupportedError();
  return computerNetwork;
}

/** Start or reconnect a computer on the network its owner may use now. */
export async function provisionOnAllowedNetwork(
  deps: { prisma: PrismaClient; sandbox: SandboxProvider },
  computer: { userId: string; homeKey: string },
  request: Parameters<SandboxProvider["provision"]>[0],
  context: AdapterContext,
): Promise<ComputerRef> {
  const network = await allowedComputerNetwork(deps, computer);
  const machine = await deps.sandbox.provision({ ...request, network }, context);
  // An administrator who changed it while the computer started found nothing to move yet.
  const latest = await allowedComputerNetwork(deps, computer);
  if (latest !== network) await deps.sandbox.setNetwork?.(machine, latest, context);
  return machine;
}

/**
 * Move every computer a person owns to `network` now. A computer that starts meanwhile reads the
 * saved limit itself. Returns how many could not be moved.
 */
export async function moveUserComputers(
  deps: { prisma: PrismaClient; sandbox: SandboxProvider },
  userId: string,
  network: ComputerNetwork,
): Promise<number> {
  const computers = await runAsSystem("find a person's computers to change their network", () =>
    deps.prisma.computer.findMany({
      where: { userId, providerRef: { not: null } },
      select: { spaceId: true, homeKey: true, kind: true, state: true },
    }),
  );
  let pending = 0;
  for (const computer of computers) {
    try {
      if (!deps.sandbox.setNetwork || !sandboxKindCapabilities(computer.kind).limitsNetwork) {
        if (network !== "open" && computer.state === "running") pending += 1;
        continue;
      }
      const context = createAdapterContext(
        { spaceId: computer.spaceId, userId },
        computer.homeKey,
        `computer-network:${randomUUID()}`,
      );
      await deps.sandbox.setNetwork({ botId: computer.homeKey, kind: computer.kind }, network, {
        ...context,
        signal: AbortSignal.timeout(60_000),
      });
    } catch (error) {
      getLogger().error("computer network change failed", error);
      pending += 1;
    }
  }
  return pending;
}
