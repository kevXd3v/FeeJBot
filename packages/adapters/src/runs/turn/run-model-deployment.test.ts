import { MISSING_MODEL_RUN_ERROR } from "@rakazo/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { deploymentModelSecret } from "../../models/deployment-model.js";
import { PiAgentRuntime } from "../../runtime/pi/pi-runtime.js";
import type { ExecutorDeps } from "../executor/executor-deps.js";
import { resolveConnectedModelKey, resolvedModelRunFields, resolveModelKey } from "./run-model.js";

const scope = { userId: "member-example", spaceId: "space-example" };
const saved = {
  deploymentModelProvider: "anthropic",
  deploymentModelId: "claude-sonnet-5",
  deploymentModelCredentialCipher: "sealed-admin-key",
  modelCreditsEnabled: false,
};

function setup(billingEnabled: boolean) {
  const load = vi.fn(async () => JSON.stringify({ kind: "api_key", key: "fake-admin-key" }));
  const deps = {
    billingEnabled,
    prisma: {
      deploymentSettings: { findUnique: vi.fn(async () => saved) },
      space: { findFirst: vi.fn(async () => null) },
      userModelPreference: { findFirst: vi.fn(async () => null) },
      userModelCredential: { findFirst: vi.fn(async () => null) },
    },
    secretStore: { load },
  } as unknown as ExecutorDeps;
  return { deps, load };
}

afterEach(() => vi.unstubAllEnvs());

describe("the model an admin set for everyone", () => {
  // First: the model catalog is built once per process, and has to see the gateway.
  it("streams a member's turn through the configured gateway with the saved key", async () => {
    const model = { provider: "deployment-gateway", id: "auto" };
    const baseUrl = "https://gateway.example.com/v1";
    vi.stubEnv(
      "RAKAZO_DEPLOYMENT_GATEWAY",
      JSON.stringify({ name: "Test gateway", baseUrl, modelId: model.id }),
    );
    const { deps, load } = setup(false);
    load.mockResolvedValueOnce(deploymentModelSecret(model.provider, "fake-gateway-key"));
    const resolved = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      model.provider,
      model.id,
      undefined,
      {
        adminSettings: {
          ...saved,
          deploymentModelProvider: model.provider,
          deploymentModelId: model.id,
        },
      },
    );
    expect(resolved.redact).toContain("fake-gateway-key");
    const chunk = {
      id: "fixture",
      choices: [
        { index: 0, delta: { role: "assistant", content: "Hello." }, finish_reason: "stop" },
      ],
    };
    const modelFetch = vi.fn<typeof globalThis.fetch>(
      async () =>
        new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
          headers: { "content-type": "text/event-stream" },
        }),
    );
    const runtime = new PiAgentRuntime({ modelFetch });
    let reply = "";
    for await (const event of runtime.run({
      botId: "bot",
      threadId: "thread",
      runId: "shared-gateway-turn",
      prompt: "Hi",
      instructions: "Answer briefly.",
      history: [],
      tools: [],
      model: { ...model, ...resolvedModelRunFields(resolved) },
    })) {
      if (event.type === "text") reply += event.text;
    }
    expect(reply).toBe("Hello.");
    expect(modelFetch).toHaveBeenCalledOnce();
    const [url, request] = modelFetch.mock.calls[0]!;
    expect(String(url)).toBe(`${baseUrl}/chat/completions`);
    expect(new Headers(request?.headers).get("authorization")).toBe("Bearer fake-gateway-key");
  });

  it.each([undefined, "fake-gateway-key"])(
    "runs a shared custom endpoint with key %s",
    async (apiKey) => {
      const { deps, load } = setup(false);
      const baseUrl = "https://gateway.example.com/v1";
      load.mockResolvedValue(JSON.stringify({ kind: "openai_compatible", baseUrl, apiKey }));
      const provider = "openai-compatible";
      const adminSettings = {
        ...saved,
        deploymentModelProvider: provider,
        deploymentModelId: "custom",
      };
      const resolved = await resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        provider,
        "custom",
        undefined,
        { adminSettings },
      );
      expect(resolved).toMatchObject({
        baseUrl,
        apiKey,
        allowPrivateEndpoint: false,
        billing: "deployment",
      });
      if (apiKey) expect(resolved.redact).toContain(apiKey);
    },
  );

  it("runs on the admin's key and redacts it", async () => {
    const { deps } = setup(false);
    vi.mocked(deps.prisma.deploymentSettings.findUnique).mockResolvedValue(null);
    const registerSecrets = vi.fn();
    const resolved = await resolveModelKey(
      deps,
      scope.userId,
      scope.spaceId,
      null,
      "anthropic",
      "claude-sonnet-5",
      registerSecrets,
      { adminSettings: saved },
    );
    expect(resolved.apiKey).toBe("fake-admin-key");
    expect(resolved.redact).toContain("fake-admin-key");
    expect(registerSecrets).toHaveBeenCalledWith(["fake-admin-key"]);
    expect(resolved.billing).toBe("deployment");
  });

  it("restores the current shared model without a personal connection", async () => {
    const { deps, load } = setup(false);
    const result = await resolveConnectedModelKey(
      deps,
      scope,
      "anthropic",
      "claude-sonnet-5",
      undefined,
      true,
    );
    expect(result.credential).toBeNull();
    expect(result.resolved.apiKey).toBe("fake-admin-key");
    expect(load).toHaveBeenCalledOnce();
  });

  it("serves only the model it was saved for", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-opus-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for the operator's own checker", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call on model credits", async () => {
    const { deps, load } = setup(true);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });

  it("is never used for a call the operator pays for", async () => {
    const { deps, load } = setup(false);
    await expect(
      resolveModelKey(
        deps,
        scope.userId,
        scope.spaceId,
        null,
        "anthropic",
        "claude-sonnet-5",
        undefined,
        { operatorFunded: true, adminSettings: saved },
      ),
    ).rejects.toThrow(MISSING_MODEL_RUN_ERROR);
    expect(load).not.toHaveBeenCalled();
  });
});
