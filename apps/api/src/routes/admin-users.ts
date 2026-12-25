import { listAdminUsers } from "../account/admin-users.js";
import type { RouterContext } from "./context.js";

export function adminUsersRoutes({ deps, authed }: RouterContext) {
  return {
    adminUsers: {
      list: authed.adminUsers.list.handler(({ context, input }) =>
        listAdminUsers(deps, context.actor.userId, input),
      ),
    },
  };
}
