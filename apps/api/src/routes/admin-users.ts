import { ClientError } from "@rakazo/core";
import {
  createAdminUser,
  issueAdminPasswordLink,
  listAdminUsers,
  removeAdminUser,
  revokeAdminUserSessions,
  setAdminUserActive,
} from "../account/admin-users.js";
import { isAdmin } from "../auth/admins.js";
import { requireIdentityConfirmation } from "../auth/identity-confirmation.js";
import type { RouterContext } from "./context.js";

export function adminUsersRoutes({ deps, authed }: RouterContext) {
  const admin = authed.use(async ({ context, next }) => {
    const adminEmails = deps.env.adminEmails?.filter((email) =>
      deps.env.accountAdminEmails?.includes(email),
    );
    if (!(await isAdmin({ prisma: deps.prisma, env: { adminEmails } }, context.actor.userId)))
      throw new ClientError("FORBIDDEN", "Account administrators only");
    return next();
  });
  const write = admin.use(async ({ context, next }) => {
    await requireIdentityConfirmation(deps.auth, context);
    return next();
  });

  return {
    adminUsers: {
      list: admin.adminUsers.list.handler(({ input }) => listAdminUsers(deps, input)),
      create: write.adminUsers.create.handler(({ context, input }) =>
        createAdminUser(deps, context.actor.userId, input),
      ),
      issuePasswordLink: write.adminUsers.issuePasswordLink.handler(({ context, input }) =>
        issueAdminPasswordLink(deps, context.actor.userId, input.userId),
      ),
      revokeSessions: write.adminUsers.revokeSessions.handler(({ context, input }) =>
        revokeAdminUserSessions(deps, context.actor.userId, input.userId),
      ),
      setActive: write.adminUsers.setActive.handler(({ context, input }) =>
        setAdminUserActive(deps, context.actor.userId, input.userId, input.active),
      ),
      remove: write.adminUsers.remove.handler(({ context, input }) =>
        removeAdminUser(deps, context.actor.userId, input),
      ),
    },
  };
}
