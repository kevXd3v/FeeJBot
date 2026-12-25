import type { AdminUser } from "@rakazo/contracts";
import { ClientError, isMessagingEmail } from "@rakazo/core";
import type { Prisma } from "@rakazo/db";
import { runAsSystem } from "@rakazo/db";
import { adminSelect, canManageAccounts } from "../auth/admins.js";
import type { RouterDeps } from "../router.js";

type AdminUsersDeps = Pick<RouterDeps, "prisma" | "env">;

const PAGE_SIZE = 50;
const USER_FIELDS = {
  serverAdmin: true,
  id: true,
  name: true,
  email: true,
  emailVerified: true,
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
  if (row.scimSubject || row._count.scimUsers > 0 || row._count.scimIdentityTombstones > 0)
    return "directory";
  return "application";
}

export async function listAdminUsers(
  deps: AdminUsersDeps,
  actorId: string,
  input: { search?: string; status: "all" | "active" | "deactivated"; after?: string },
) {
  const actor = await deps.prisma.user.findUnique({ where: { id: actorId }, select: adminSelect });
  if (!canManageAccounts(deps.env, actor))
    throw new ClientError("FORBIDDEN", "Account administrators only");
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
  return {
    users: rows.slice(0, PAGE_SIZE).map(
      (row): AdminUser => ({
        id: row.id,
        email: row.email,
        name: row.name,
        emailVerified: row.emailVerified,
        deactivatedAt: row.deactivatedAt?.toISOString() ?? null,
        managedBy: managedBy(deps, row),
      }),
    ),
    next: rows.length > PAGE_SIZE ? (rows[PAGE_SIZE - 1]?.id ?? null) : null,
  };
}
