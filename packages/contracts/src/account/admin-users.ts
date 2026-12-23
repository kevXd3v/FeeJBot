import { oc } from "@orpc/contract";
import * as z from "zod";
import { hasNoNulByte, Id, IsoDate } from "../ids.js";

const UserId = Id.pipe(z.string().max(128));
const UserStatus = z.enum(["active", "deactivated", "all"]);
const AdminUserSchema = z.object({
  id: UserId,
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  deactivatedAt: IsoDate.nullable(),
  managedBy: z.enum(["deployment", "directory", "messaging", "application"]),
});
export type AdminUser = z.infer<typeof AdminUserSchema>;

export const adminUsersRpc = {
  adminUsers: {
    list: oc
      .input(
        z.object({
          search: z.string().trim().max(254).refine(hasNoNulByte).optional(),
          status: UserStatus.default("all"),
          after: UserId.optional(),
        }),
      )
      .output(
        z.object({
          users: z.array(AdminUserSchema),
          next: UserId.nullable(),
        }),
      ),
  },
};
