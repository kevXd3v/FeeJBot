import { getLogger } from "@rakazo/logging";
import type Docker from "dockerode";

/**
 * A network created without a subnet takes the next one from Docker's default address
 * pools, which hold some thirty networks in all. A host that runs other projects'
 * networks beside this stack can use them up, and Docker then refuses every new
 * network. Such a network is created again with the first free /28 of 10.79.0.0/16,
 * a range outside every default pool, after checking that it overlaps no network that
 * exists. The range is IPv4 only. Any other failure, and a range with no free subnet,
 * surfaces the original error.
 */
const FALLBACK_RANGE = 0x0a4f0000;
const FALLBACK_BITS = 28;

export function isAddressPoolExhausted(error: unknown) {
  return /fully subnetted|address pools exhausted/i.test(String(error));
}

type Cidr = { base: number; bits: number };

function parseCidr(cidr: string): Cidr | undefined {
  const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\/(\d{1,2})$/.exec(cidr);
  if (!match) return undefined;
  const octets = match.slice(1, 5).map(Number);
  const bits = Number(match[5]);
  if (octets.some((octet) => octet > 255) || bits > 32) return undefined;
  const base = ((octets[0]! << 24) | (octets[1]! << 16) | (octets[2]! << 8) | octets[3]!) >>> 0;
  return { base, bits };
}

function overlaps(left: Cidr, right: Cidr) {
  const bits = Math.min(left.bits, right.bits);
  const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
  return (left.base & mask) === (right.base & mask);
}

/** The first /28 of the fallback range that overlaps none of the given subnets. */
export function fallbackSubnet(subnets: string[]) {
  const used = subnets.flatMap((subnet) => {
    const cidr = parseCidr(subnet);
    return cidr ? [cidr] : [];
  });
  const span = 1 << (32 - FALLBACK_BITS);
  for (let index = 0; index < 1 << (FALLBACK_BITS - 16); index++) {
    const base = (FALLBACK_RANGE + index * span) >>> 0;
    if (used.some((cidr) => overlaps({ base, bits: FALLBACK_BITS }, cidr))) continue;
    return `${[24, 16, 8, 0].map((shift) => (base >>> shift) & 255).join(".")}/${FALLBACK_BITS}`;
  }
  return undefined;
}

// Undefined when the networks cannot be listed: no subnet is then known to be free.
async function subnetsInUse(docker: Docker) {
  try {
    return (await docker.listNetworks()).flatMap((network) =>
      (network.IPAM?.Config ?? []).flatMap((config) => (config.Subnet ? [config.Subnet] : [])),
    );
  } catch {
    return undefined;
  }
}

export async function createNetworkFromPoolOrSubnet(
  docker: Docker,
  options: Docker.NetworkCreateOptions,
): Promise<Docker.Network> {
  try {
    return await docker.createNetwork(options);
  } catch (error) {
    if (!isAddressPoolExhausted(error)) throw error;
    const inUse = await subnetsInUse(docker);
    const subnet = inUse && fallbackSubnet(inUse);
    if (!subnet) throw error;
    getLogger().warn("Docker address pools are full: network created with an explicit subnet", {
      network: options.Name,
      subnet,
    });
    return docker.createNetwork({
      ...options,
      EnableIPv6: false,
      IPAM: { Driver: "default", Config: [{ Subnet: subnet }] },
    });
  }
}
