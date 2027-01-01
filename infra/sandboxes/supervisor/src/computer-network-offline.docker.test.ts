import { randomUUID } from "node:crypto";
import { networkInterfaces } from "node:os";
import type Docker from "dockerode";
import { afterAll, beforeAll, expect, it } from "vitest";
import { computerNetworkNameFor } from "./computer-spec.js";

/**
 * Opt-in check of a real daemon (Docker Engine 28+, internet access): a running computer moved
 * offline reaches nothing, keeps running, stays reachable for the supervisor's network peers,
 * and gets its access back. Needs an image with bash and coreutils in RAKAZO_COMPUTER_IMAGE.
 */
const enabled = process.env.VERIFY_DOCKER_COMPUTER_OFFLINE === "1";
const image = process.env.RAKAZO_COMPUTER_IMAGE ?? "rakazo/computer:local";
const bots = [0, 1].map(() => `offline-${randomUUID().slice(0, 8)}`) as [string, string];
const OWNER = "offline-test";
const created: Docker.Container[] = [];
let docker: Docker;
let networks: typeof import("./networks.js");

beforeAll(async () => {
  if (!enabled) return;
  process.env.SANDBOX_SCREEN_NETWORK = "isolated";
  process.env.SANDBOX_COMPUTER_EGRESS = "open";
  ({ docker } = await import("./context.js"));
  networks = await import("./networks.js");
});

afterAll(async () => {
  if (!enabled) return;
  await Promise.all(created.map((c) => c.remove({ force: true }).catch(() => undefined)));
  for (const bot of bots)
    await docker
      .getNetwork(computerNetworkNameFor(bot))
      .remove()
      .catch(() => undefined);
});

async function start(bot: string) {
  await networks.ensureBotNetwork(bot, OWNER, "open");
  const container = await docker.createContainer({
    Image: image,
    // Listens on 7000 the way a computer's desktop does.
    Entrypoint: [
      "bash",
      "-c",
      "command -v python3 >/dev/null && exec python3 -m http.server 7000; exec sleep 600",
    ],
    Cmd: [],
    HostConfig: {
      NetworkMode: computerNetworkNameFor(bot),
      CapDrop: ["ALL"],
      SecurityOpt: ["no-new-privileges:true"],
    },
  });
  created.push(container);
  await container.start();
  return container;
}

/** Whether bash in the container opens a TCP connection; also proves the container still runs. */
async function connects(container: Docker.Container, host: string, port: number) {
  const exec = await container.exec({
    Cmd: ["timeout", "4", "bash", "-c", `exec 3<>/dev/tcp/${host}/${port}`],
    AttachStdout: true,
    AttachStderr: true,
  });
  const stream = await exec.start({});
  stream.resume();
  await new Promise((resolve) => stream.on("end", resolve));
  const { ExitCode } = await exec.inspect();
  // 1: refused, unreachable or no such name. 124: timed out.
  expect([0, 1, 124]).toContain(ExitCode);
  return ExitCode === 0;
}

const addressOf = async (container: Docker.Container, bot: string) =>
  (await container.inspect()).NetworkSettings.Networks[computerNetworkNameFor(bot)]!.IPAddress;

it.skipIf(!enabled)(
  "takes a running computer offline and back without stopping it",
  { timeout: 180_000 },
  async () => {
    const [bot, otherBot] = bots;
    const computer = await start(bot);
    const other = await start(otherBot);
    const before = (await computer.inspect()).State;
    const hostAddresses = Object.values(networkInterfaces())
      .flat()
      .filter((entry) => entry?.family === "IPv4" && !entry.internal)
      .map((entry) => entry!.address);
    expect(await connects(computer, "1.1.1.1", 443)).toBe(true);
    expect(await connects(computer, "example.com", 443)).toBe(true);

    await networks.moveBotComputer(computer, bot, OWNER, "offline");
    // Again, as a retry after a lost answer would.
    await networks.moveBotComputer(computer, bot, OWNER, "offline");

    const info = await docker.getNetwork(computerNetworkNameFor(bot)).inspect();
    expect(info.Internal).toBe(true);
    const gateway = info.IPAM?.Config?.[0]?.Gateway;
    const destinations: [string, number][] = [
      ["1.1.1.1", 443],
      ["example.com", 443],
      ["169.254.169.254", 80],
      [await addressOf(other, otherBot), 7000],
      ...hostAddresses.map((address): [string, number] => [address, 22]),
      ...(gateway ? [[gateway, 22] as [string, number]] : []),
    ];
    for (const [host, port] of destinations)
      expect(await connects(computer, host, port), `${host}:${port}`).toBe(false);
    const after = (await computer.inspect()).State;
    expect([after.Running, after.StartedAt]).toEqual([true, before.StartedAt]);

    // The supervisor and web proxy join the network to reach the desktop.
    await docker.getNetwork(computerNetworkNameFor(bot)).connect({ Container: other.id });
    expect(await connects(other, await addressOf(computer, bot), 7000)).toBe(true);
    expect(await connects(other, "1.1.1.1", 443)).toBe(true);
    await docker
      .getNetwork(computerNetworkNameFor(bot))
      .disconnect({ Container: other.id, Force: true });

    await networks.moveBotComputer(computer, bot, OWNER, "open");
    expect(await connects(computer, "1.1.1.1", 443)).toBe(true);
    expect((await computer.inspect()).State.StartedAt).toBe(before.StartedAt);
  },
);
