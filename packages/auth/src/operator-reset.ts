import { createHash, randomBytes } from "node:crypto";

export const OPERATOR_RESET_TOKEN_PREFIX = "provisioned-";
export const OPERATOR_RESET_REQUEST_PREFIX = `reset-password:${OPERATOR_RESET_TOKEN_PREFIX}`;
export const OPERATOR_RESET_STORAGE_PREFIX = "provisioned-reset:";

export function hashOperatorResetIdentifier(identifier: string): string {
  return (
    OPERATOR_RESET_STORAGE_PREFIX + createHash("sha256").update(identifier).digest("base64url")
  );
}

export function operatorPasswordLink(webOrigin: string, now = Date.now()) {
  const token = OPERATOR_RESET_TOKEN_PREFIX + randomBytes(32).toString("base64url");
  const url = new URL("/reset-password", webOrigin);
  // A fragment stays out of HTTP and CDN access logs. The app sends the token in the reset POST.
  url.hash = new URLSearchParams({ token }).toString();
  return {
    url: url.href,
    identifier: hashOperatorResetIdentifier(`reset-password:${token}`),
    expiresAt: new Date(now + 30 * 60_000),
  };
}
