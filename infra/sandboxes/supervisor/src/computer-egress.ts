import type Docker from "dockerode";

/** What one computer's network enforces. The deployment chooses open or restricted for everyone. */
export type ComputerEgressMode = "open" | "restricted" | "offline";

/** What the API asks for one computer; see computerEgressModeFor. */
export const COMPUTER_NETWORKS = ["open", "isolated", "offline"] as const;
export type ComputerNetwork = (typeof COMPUTER_NETWORKS)[number];

const GATEWAY_MODE = "com.docker.network.bridge.gateway_mode_ipv4";
const BRIDGE_NAME = "com.docker.network.bridge.name";

/** The part of a computer network's create options that enforces `egress`. */
export function egressNetworkOptions(
  egress: ComputerEgressMode,
  bridge: string,
  ipv6: boolean,
): Pick<Docker.NetworkCreateOptions, "EnableIPv6" | "Internal" | "Options"> {
  if (egress === "open") return ipv6 ? { EnableIPv6: true } : {};
  if (egress === "restricted") return { Options: { [BRIDGE_NAME]: bridge } };
  // Docker itself drops everything that leaves an internal network, and the isolated gateway
  // mode gives the host no address on it, so neither depends on firewall rules of ours.
  return {
    Internal: true,
    EnableIPv6: false,
    Options: { [BRIDGE_NAME]: bridge, [GATEWAY_MODE]: "isolated" },
  };
}

/** Whether an existing computer network already enforces `egress`. */
export function networkEnforces(
  info: Pick<Docker.NetworkInspectInfo, "Internal" | "Options">,
  egress: ComputerEgressMode,
  bridge: string,
): boolean {
  if (egress === "offline")
    return info.Internal === true && info.Options?.[GATEWAY_MODE] === "isolated";
  if (info.Internal) return false;
  return egress === "open" || info.Options?.[BRIDGE_NAME] === bridge;
}
