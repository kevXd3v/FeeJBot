import { isRecord } from "@rakazo/core";
import { assertAllowedOpenAiCompatibleUrl } from "./openai-compatible-url.js";

export const DEPLOYMENT_GATEWAY_PROVIDER = "deployment-gateway";

/** An operator-pinned destination, not a URL an account can enter with the shared key. */
export function deploymentGateway(env: NodeJS.ProcessEnv = process.env) {
  const value = env.RAKAZO_DEPLOYMENT_GATEWAY?.trim();
  if (!value) return undefined;
  try {
    const data: unknown = JSON.parse(value);
    if (!isRecord(data)) throw new Error();
    const { name, baseUrl, modelId } = data;
    if (
      typeof name !== "string" ||
      !name.trim() ||
      name.length > 64 ||
      typeof baseUrl !== "string" ||
      baseUrl.length > 1024 ||
      typeof modelId !== "string" ||
      !/^[\w./:@+-]{1,256}$/.test(modelId.trim())
    )
      throw new Error();
    const raw = new URL(baseUrl);
    if (raw.protocol !== "https:" || raw.search || raw.hash) throw new Error();
    const url = assertAllowedOpenAiCompatibleUrl(baseUrl, { allowPublic: true });
    return { name: name.trim(), baseUrl: url.href, modelId: modelId.trim() };
  } catch {
    throw new Error(
      "RAKAZO_DEPLOYMENT_GATEWAY must name a public HTTPS base URL, name and modelId",
    );
  }
}
