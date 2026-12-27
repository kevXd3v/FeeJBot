import { oc } from "@orpc/contract";
import * as z from "zod";
import { hasNoNulByte, Id, IsoDate } from "../ids.js";

const Email = z.string().trim().toLowerCase().max(254).email();
const UserId = Id.pipe(z.string().max(128));
/** Where a person's computers can connect: anywhere, the public internet only, or nowhere. */
export const ComputerNetworkSchema = z.enum(["open", "isolated", "offline"]);
export type ComputerNetwork = z.infer<typeof ComputerNetworkSchema>;
const Limits = z.object({
  /** Model tokens per Asia/Bangkok day; null is unlimited. */
  dailyTokenLimit: z.number().int().min(1).max(1_000_000_000_000).nullable(),
  computerNetwork: ComputerNetworkSchema,
});
const UserStatus = z.enum(["active", "deactivated", "all"]);
const AdminUserSchema = z.object({
  id: UserId,
  name: z.string(),
  email: z.string(),
  emailVerified: z.boolean(),
  deactivatedAt: IsoDate.nullable(),
  managedBy: z.enum(["deployment", "directory", "messaging", "application"]),
  limits: Limits.extend({ tokensToday: z.number() }),
});
const SetupLink = z.object({ url: z.url(), expiresAt: IsoDate });
const Mutated = z.object({ ok: z.literal(true) });
const Target = z.object({ userId: UserId });

export type AdminUser = z.infer<typeof AdminUserSchema>;
export type AdminUserSetupLink = z.infer<typeof SetupLink>;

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
          passwordAuth: z.boolean(),
        }),
      ),
    create: oc
      .input(
        z.object({ name: z.string().trim().min(1).max(100).refine(hasNoNulByte), email: Email }),
      )
      .output(SetupLink),
    issuePasswordLink: oc.input(Target).output(SetupLink),
    revokeSessions: oc.input(Target).output(Mutated),
    setActive: oc.input(Target.extend({ active: z.boolean() })).output(Mutated),
    /** `pending` counts running computers that could not be moved to the new network yet. */
    setLimits: oc
      .input(Target.extend(Limits.shape))
      .output(z.object({ pending: z.number().int() })),
    remove: oc.input(Target.extend({ confirmEmail: Email })).output(Mutated),
  },
};
