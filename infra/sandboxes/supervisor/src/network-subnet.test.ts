import { describe, expect, it } from "vitest";
import { fallbackSubnet } from "./network-subnet.js";

describe("fallback subnet", () => {
  it("skips the subnets in use and no others", () => {
    expect(fallbackSubnet(["10.79.0.0/28", "10.79.0.16/28", "172.22.0.0/16"])).toBe(
      "10.79.0.32/28",
    );
  });

  it("counts a smaller subnet inside a /28 as using it", () => {
    expect(fallbackSubnet(["10.79.0.5/32"])).toBe("10.79.0.16/28");
  });

  it("gives up when an existing network covers the whole range", () => {
    expect(fallbackSubnet(["10.0.0.0/8"])).toBeUndefined();
  });
});
