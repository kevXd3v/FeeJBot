import { randomUUID } from "node:crypto";
import { moveUserComputers } from "@rakazo/adapters";
import { OPERATOR_RESET_STORAGE_PREFIX, operatorPasswordLink } from "@rakazo/auth";
import type { AdminUser, AdminUserSetupLink, ComputerNetwork } from "@rakazo/contracts";
import { ClientError, isMessagingEmail } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import {
  bootstrapUserSpace,
  isUniqueViolation,
  LeaseHeldError,
  listUserRestrictions,
  OwnedOrganizationHasMembersError,
  recordSecurityEvent,
  runAsSystem,
  SpaceDeletionInProgressError,
  saveUserRestrictions,
  withLease,
} from "@rakazo/db";
import type { RouterDeps } from "../router.js";
import { setAccountActive } from "./account-status.js";

type AdminUsersDeps = Pick<
  RouterDeps,
  "auth" | "prisma" | "accountAdministration" | "env" | "sandbox"
>;

const PAGE_SIZE = 50;
const USER_FIELDS = {
  id: true,
  name: true,
  email: true,
  emailVerified: true,
  serverAdmin: true,
  deactivatedAt: true,
  _count: { select: { scimUsers: true, scimIdentityTombstones: true } },
  scimSubject: { select: { userId: true } },
} as const;
type UserRow = Prisma.UserGetPayload<{ select: typeof USER_FIELDS }>;

function deploymentAdmin(deps: AdminUsersDeps, email: string): boolean {
  return deps.env.adminEmails?.includes(email.toLowerCase()) ?? false;
}

function managedBy(deps: AdminUsersDeps, row: UserRow): AdminUser["managedBy"] {
  if (row.serverAdmin || deploymentAdmin(deps, row.email)) return "deployment";
  if (isMessagingEmail(row.email)) return "messaging";
  if (
    deps.env.directoryProvisioning &&
    (row.scimSubject || row._count.scimUsers > 0 || row._count.scimIdentityTombstones > 0)
  )
    return "directory";
  return "application";
}

export async function listAdminUsers(
  deps: AdminUsersDeps,
  input: { search?: string; status: "all" | "active" | "deactivated"; after?: string },
) {
  // Treat search as literal text, not a SQL LIKE pattern.
  const text = input.search?.replace(/[\\%_]/g, "\\$&");
  const match = text ? { contains: text, mode: "insensitive" as const } : undefined;
  const rows = await runAsSystem("list account metadata for a verified account administrator", () =>
    deps.prisma.user.findMany({
      where: {
        ...(input.after ? { id: { gt: input.after } } : {}),
        ...(input.status === "active" ? { deactivatedAt: null } : {}),
        ...(input.status === "deactivated" ? { deactivatedAt: { not: null } } : {}),
        ...(match ? { OR: [{ name: match }, { email: match }] } : {}),
      },
      select: USER_FIELDS,
      orderBy: { id: "asc" },
      take: PAGE_SIZE + 1,
    }),
  );
  const limits = await listUserRestrictions(
    deps.prisma,
    rows.map((row) => row.id),
  );
  return {
    users: rows.slice(0, PAGE_SIZE).map(
      (row): AdminUser => ({
        id: row.id,
        email: row.email,
        name: row.name,
        emailVerified: row.emailVerified,
        deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
        managedBy: managedBy(deps, row),
        limits: limits(row.id),
      }),
    ),
    next: rows.length > PAGE_SIZE ? (rows[PAGE_SIZE - 1]?.id ?? null) : null,
    passwordAuth: deps.env.passwordAuth !== false,
  };
}

function checkPasswordsEnabled(deps: AdminUsersDeps): void {
  if (deps.env.passwordAuth === false)
    throw new ClientError(
      "FORBIDDEN",
      "Password sign-in is disabled. Provision accounts through your identity provider.",
    );
}

async function writeLink(
  tx: Pick<Prisma.TransactionClient, "verification">,
  origin: string,
  userId: string,
): Promise<AdminUserSetupLink> {
  const { url, identifier, expiresAt } = operatorPasswordLink(origin);
  await tx.verification.deleteMany({
    where: { identifier: { startsWith: OPERATOR_RESET_STORAGE_PREFIX }, value: userId },
  });
  await tx.verification.create({
    data: { id: randomUUID(), identifier, value: userId, expiresAt },
  });
  return { url, expiresAt: expiresAt.toISOString() };
}

const duplicateAccount = () => new ClientError("CONFLICT", "An account already has that email");

export async function createAdminUser(
  deps: AdminUsersDeps,
  actorId: string,
  input: { name: string; email: string },
): Promise<AdminUserSetupLink> {
  checkPasswordsEnabled(deps);
  if (deploymentAdmin(deps, input.email) || isMessagingEmail(input.email))
    throw new ClientError("FORBIDDEN", "This address cannot be provisioned here");
  const userId = randomUUID();
  return runAsSystem("privately provision an ordinary account", async () => {
    const link = await deps.prisma.$transaction(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { email: { equals: input.email, mode: "insensitive" } },
        select: { id: true },
      });
      if (existing) throw duplicateAccount();
      try {
        // The operator attests the recipient's address. There is no password before redemption.
        await tx.user.create({ data: { id: userId, ...input, emailVerified: true } });
      } catch (error) {
        if (isUniqueViolation(error)) throw duplicateAccount();
        throw error;
      }
      await bootstrapUserSpace(tx, { id: userId });
      return writeLink(tx, deps.env.webOrigin, userId);
    });
    await recordSecurityEvent({
      type: "auth.account.provisioned",
      userId: actorId,
      metadata: { targetUserId: userId, by: "account_administrator" },
    });
    return link;
  });
}

async function withManagedAccount<T>(
  deps: AdminUsersDeps,
  userId: string,
  actorId: string,
  work: (target: UserRow) => Promise<T>,
) {
  if (userId === actorId)
    throw new ClientError("FORBIDDEN", "Use Settings to manage your own account");
  return runAsSystem("change an ordinary account as a verified account administrator", async () => {
    try {
      // A deletion and a reactivation, for example, must not run together.
      return await withLease(deps.prisma, `admin-user:${userId}`, { ttlMs: 60_000 }, async () => {
        const target = await deps.prisma.user.findUnique({
          where: { id: userId },
          select: USER_FIELDS,
        });
        if (!target) throw new ClientError("NOT_FOUND", "Account not found");
        const owner = managedBy(deps, target);
        if (owner === "deployment")
          throw new ClientError("FORBIDDEN", "Deployment administrator accounts are protected");
        if (owner === "directory")
          throw new ClientError("CONFLICT", "Manage this account in its identity provider");
        return work(target);
      });
    } catch (error) {
      if (error instanceof LeaseHeldError)
        throw new ClientError(
          "CONFLICT",
          "This account is already being updated. Try again shortly.",
        );
      throw error;
    }
  });
}

export function issueAdminPasswordLink(deps: AdminUsersDeps, actorId: string, userId: string) {
  checkPasswordsEnabled(deps);
  return withManagedAccount(deps, userId, actorId, async (target) => {
    if (target.deactivatedAt || !target.emailVerified || isMessagingEmail(target.email))
      throw new ClientError("CONFLICT", "An active, verified account is required");
    const link = await deps.prisma.$transaction((tx) => writeLink(tx, deps.env.webOrigin, userId));
    await recordSecurityEvent({
      type: "auth.account.password_link_issued",
      userId: actorId,
      metadata: { targetUserId: userId, by: "account_administrator" },
    });
    return link;
  });
}

export function revokeAdminUserSessions(deps: AdminUsersDeps, actorId: string, userId: string) {
  return withManagedAccount(deps, userId, actorId, async () => {
    const { internalAdapter } = await deps.auth.$context;
    await internalAdapter.deleteUserSessions(userId);
    await deps.prisma.pageApp.deleteMany({ where: { userId } });
    await recordSecurityEvent({
      type: "auth.session.revoked",
      userId: actorId,
      metadata: { targetUserId: userId, by: "account_administrator" },
    });
    return { ok: true as const };
  });
}

export function setAdminUserActive(
  deps: AdminUsersDeps,
  actorId: string,
  userId: string,
  active: boolean,
) {
  return withManagedAccount(deps, userId, actorId, async () => {
    const administration = deps.accountAdministration;
    if (!administration)
      throw new ClientError("SERVICE_UNAVAILABLE", "Account administration is unavailable");
    const outcome = await setAccountActive(
      administration.status,
      userId,
      active,
      Boolean(deps.env.directoryProvisioning),
      actorId,
    );
    if (outcome === "directory")
      throw new ClientError("CONFLICT", "Manage this account in its identity provider");
    return { ok: true as const };
  });
}

/** Limits apply to every account, administrators' own included: none of them removes access. */
export async function setAdminUserLimits(
  deps: AdminUsersDeps,
  actorId: string,
  input: { userId: string; dailyTokenLimit: number | null; computerNetwork: ComputerNetwork },
) {
  const { userId, ...limits } = input;
  const target = await deps.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!target) throw new ClientError("NOT_FOUND", "Account not found");
  const previous = await saveUserRestrictions(deps.prisma, userId, limits);
  await recordSecurityEvent({
    type: "deployment.settings.changed",
    userId: actorId,
    metadata: { targetUserId: userId, by: "account_administrator", changed: "limits", ...limits },
  });
  // Saving a block again retries the computers it could not reach before.
  const moves = previous !== "open" || limits.computerNetwork !== "open";
  return { pending: moves ? await moveUserComputers(deps, userId, limits.computerNetwork) : 0 };
}

export function removeAdminUser(
  deps: AdminUsersDeps,
  actorId: string,
  input: { userId: string; confirmEmail: string },
) {
  const { userId, confirmEmail } = input;
  return withManagedAccount(deps, userId, actorId, async (target) => {
    if (!target.deactivatedAt)
      throw new ClientError("CONFLICT", "Deactivate the account before deleting it");
    if (target.email.toLowerCase() !== confirmEmail)
      throw new ClientError("BAD_REQUEST", "The confirmation email does not match");
    const administration = deps.accountAdministration;
    if (!administration)
      throw new ClientError("SERVICE_UNAVAILABLE", "Account administration is unavailable");
    const metadata = { actorUserId: actorId, by: "account_administrator" };
    await recordSecurityEvent({ type: "auth.account.delete_requested", userId, metadata });
    try {
      await administration.remove(userId);
    } catch (error) {
      if (
        error instanceof OwnedOrganizationHasMembersError ||
        error instanceof SpaceDeletionInProgressError
      )
        throw new ClientError("CONFLICT", error.message);
      throw error;
    }
    await recordSecurityEvent({ type: "auth.account.deleted", userId, metadata });
    return { ok: true as const };
  });
}
