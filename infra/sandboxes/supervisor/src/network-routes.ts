import { Hono } from "hono";
import { z } from "zod";
import { COMPUTER_NETWORKS } from "./computer-egress.js";
import { computerNetworkOwnerFor } from "./computer-spec.js";
import { dataDir, inspectSupervisorContainer } from "./context.js";
import { findBotContainer, identityHeaders } from "./identity.js";
import { withBotLifecycleLock } from "./locks.js";
import { computerEgressModeFor, moveBotComputer } from "./networks.js";
import { logRequestFailure } from "./request-failures.js";
import { assertRequestIdentity } from "./supervisor-logic.js";

export const computerNetworkRoutes = new Hono();

/** An administrator changed what a person's computers may reach. Applies to a running one now. */
computerNetworkRoutes.post("/computers/network", async (c) => {
  const headers = identityHeaders(c);
  try {
    const body = z
      .object({
        botId: z.string().min(1),
        spaceId: z.string().min(1),
        network: z.enum(COMPUTER_NETWORKS),
      })
      .parse(await c.req.json());
    assertRequestIdentity(headers.botId, headers.spaceId, body);
    return await withBotLifecycleLock(body.botId, async () => {
      const existing = await findBotContainer(body.botId, body.spaceId);
      if (!existing) return c.json({ moved: false });
      const egressMode = await computerEgressModeFor(body.network);
      const owner = computerNetworkOwnerFor(dataDir, await inspectSupervisorContainer());
      await moveBotComputer(existing, body.botId, owner, egressMode);
      return c.json({ moved: true });
    });
  } catch (error) {
    logRequestFailure(error);
    return c.json({ error: error instanceof Error ? error.message : String(error) }, 500);
  }
});
