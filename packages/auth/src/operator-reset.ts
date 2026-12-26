import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@rakazo/db";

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

/** A grant or directory enrollment may have changed since the operator issued the link. */
export async function operatorResetAllowed(
  prisma: PrismaClient,
  userId: string,
  env: { protectedAdminEmails?: readonly string[]; directoryProvisioning?: boolean },
) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      email: true,
      emailVerified: true,
      deactivatedAt: true,
      accountTeardownStarted: true,
      serverAdmin: true,
      scimSubject: { select: { userId: true } },
      _count: { select: { scimUsers: true, scimIdentityTombstones: true } },
    },
  });
  return Boolean(
    user?.emailVerified &&
      !user.deactivatedAt &&
      !user.accountTeardownStarted &&
      !user.serverAdmin &&
      !env.protectedAdminEmails?.includes(user.email.toLowerCase()) &&
      !(
        env.directoryProvisioning &&
        (user.scimSubject || user._count.scimUsers || user._count.scimIdentityTombstones)
      ),
  );
}
