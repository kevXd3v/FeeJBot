import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAuth, OPERATOR_RESET_STORAGE_PREFIX } from "@rakazo/auth";
import type { AdminUserSetupLink, RpcOutput } from "@rakazo/contracts";
import { asSystem, bootstrapUserSpace } from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AppHandles } from "../app.js";
import { createApp } from "../app.js";

function sessionCookieHeader(response: Response) {
  return response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0])
    .join("; ");
}

const databaseUrl = process.env.VERIFY_DATABASE === "1" ? process.env.DATABASE_URL : undefined;
const webOrigin = "http://127.0.0.1:5173";
const password = "synthetic-testing-password-2345";
const authSecret = "offline-test-only-identity-secret-over-32-characters";
const stamp = randomUUID().slice(0, 12);
const owner = `account-admin-${stamp}@example.test`;
const pluginAdmin = `plugin-admin-${stamp}@example.test`;
const outsider = `ordinary-${stamp}@example.test`;

function tokenOf(link: AdminUserSetupLink) {
  const url = new URL(link.url);
  expect(url.search).toBe("");
  return new URLSearchParams(url.hash.slice(1)).get("token")!;
}

describe.skipIf(!databaseUrl)("private web account administration", () => {
  let handles: AppHandles;
  let db: AppHandles["prisma"];
  let dataDir: string;
  let ownerCookie: string;
  let pluginCookie: string;
  let outsiderCookie: string;
  let ownerId: string;

  const post = (path: string, data: object, cookie?: string, origin = webOrigin) =>
    handles.app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json", origin, ...(cookie ? { cookie } : {}) },
      body: JSON.stringify(data),
    });
  const rpc = (procedure: string, data: object, cookie?: string, origin?: string) =>
    post(`/rpc/adminUsers/${procedure}`, { json: data }, cookie, origin);

  async function signIn(email: string, currentPassword = password) {
    const response = await post("/api/auth/sign-in/email", { email, password: currentPassword });
    expect(response.status).toBe(200);
    return sessionCookieHeader(response);
  }

  async function provision(label: string) {
    const email = `${label}-${stamp}@example.test`;
    const response = await rpc("create", { name: label, email }, ownerCookie);
    expect(response.status).toBe(200);
    const { json: link } = (await response.json()) as { json: AdminUserSetupLink };
    const { id } = await db.user.findUniqueOrThrow({ where: { email }, select: { id: true } });
    return { email, id, link };
  }

  const reset = (link: AdminUserSetupLink, newPassword = password) =>
    post("/api/auth/reset-password", { newPassword, token: tokenOf(link) });

  beforeAll(async () => {
    dataDir = await mkdtemp(join(tmpdir(), "rakazo-admin-users-"));
    handles = await createApp({
      databaseUrl: databaseUrl!,
      dataDir,
      authSecret,
      authUrl: webOrigin,
      webOrigin,
      signupsEnabled: "false",
      signupAllowlist: owner,
      adminEmails: [owner, pluginAdmin],
      accountAdminEmails: [owner, outsider],
      agentRuntime: "scripted",
      sandboxProvider: "fake",
      wakeupDriver: "memory",
    });
    db = asSystem(handles.prisma);
    const auth = createAuth(db, {
      secret: authSecret,
      baseURL: webOrigin,
      webOrigin,
      signupsEnabled: "false",
      signupAllowlist: "",
    });
    const hash = await (await auth.$context).password.hash(password);
    for (const email of [owner, pluginAdmin, outsider]) {
      const id = randomUUID();
      await db.user.create({
        data: {
          id,
          email,
          name: email.split("@")[0]!,
          emailVerified: true,
          serverAdmin: email === outsider,
          accounts: {
            create: { id: randomUUID(), providerId: "credential", accountId: id, password: hash },
          },
        },
      });
      await bootstrapUserSpace(db, { id });
      if (email === owner) ownerId = id;
    }
    ownerCookie = await signIn(owner);
    pluginCookie = await signIn(pluginAdmin);
    outsiderCookie = await signIn(outsider);
    const confirmation = await post("/api/auth/confirm-identity", { password }, ownerCookie);
    expect(confirmation.status).toBe(200);
  });

  afterAll(async () => {
    await handles?.stop();
    if (dataDir) await rm(dataDir, { recursive: true, force: true });
  });

  it("limits metadata and writes to verified accounts in both allowlists", async () => {
    expect((await rpc("list", { status: "all" })).status).toBe(401);
    expect((await rpc("list", { status: "all" }, pluginCookie)).status).toBe(403);
    expect((await rpc("list", { status: "all" }, outsiderCookie)).status).toBe(403);
    expect(
      (await rpc("setActive", { userId: ownerId, active: false }, outsiderCookie)).status,
    ).toBe(403);
    const result = await rpc("list", { status: "all", search: owner }, ownerCookie);
    expect(result.status).toBe(200);
    expect(result.headers.get("cache-control")).toBe("no-store");
    const { json } = (await result.json()) as { json: RpcOutput<"adminUsers/list"> };
    expect(json.users).toEqual([
      {
        id: ownerId,
        name: owner.split("@")[0],
        email: owner,
        emailVerified: true,
        deactivatedAt: null,
        managedBy: "deployment",
        limits: { dailyTokenLimit: null, computerNetwork: "open", tokensToday: 0 },
      },
    ]);
  });

  it("requires identity confirmation per session and refuses cross-origin cookie requests", async () => {
    const input = { name: "Refused", email: `refused-${stamp}@example.test` };
    const fresh = await signIn(owner);
    const unconfirmed = await rpc("create", input, fresh);
    expect(unconfirmed.status).toBe(403);
    expect(await unconfirmed.json()).toMatchObject({
      json: { code: "IDENTITY_CONFIRMATION_REQUIRED" },
    });
    expect((await rpc("create", input, ownerCookie, "https://sibling.example.test")).status).toBe(
      403,
    );
    expect(await db.user.count({ where: { email: input.email } })).toBe(0);
  });

  it("rejects changes to the logged-in administrator and other deployment admins", async () => {
    const peer = await db.user.findUniqueOrThrow({ where: { email: pluginAdmin } });
    expect((await rpc("setActive", { userId: ownerId, active: false }, ownerCookie)).status).toBe(
      403,
    );
    expect((await rpc("issuePasswordLink", { userId: peer.id }, ownerCookie)).status).toBe(403);
    expect(
      (await rpc("create", { name: "Protected", email: pluginAdmin.toUpperCase() }, ownerCookie))
        .status,
    ).toBe(403);
  });

  it("protects new server admins from operator changes and outstanding password links", async () => {
    const user = await provision("server-admin");
    await db.user.update({ where: { id: user.id }, data: { serverAdmin: true } });
    expect((await reset(user.link)).status).toBe(400);
    expect((await rpc("issuePasswordLink", { userId: user.id }, ownerCookie)).status).toBe(403);
    expect((await rpc("setActive", { userId: user.id, active: false }, ownerCookie)).status).toBe(
      403,
    );
  });

  it("creates a private account whose single-use link installs its first password", async () => {
    const user = await provision("member");
    expect(await db.account.count({ where: { userId: user.id } })).toBe(0);
    const [stored] = await db.verification.findMany({ where: { value: user.id } });
    expect(stored?.identifier.startsWith(OPERATOR_RESET_STORAGE_PREFIX)).toBe(true);
    expect(stored?.identifier.includes(tokenOf(user.link))).toBe(false);
    expect((await reset(user.link)).status).toBe(200);
    expect((await reset(user.link)).status).toBe(400);
    const cookie = await signIn(user.email);
    expect((await rpc("list", { status: "all" }, cookie)).status).toBe(403);
    expect(
      (await rpc("create", { name: "Duplicate", email: user.email.toUpperCase() }, ownerCookie))
        .status,
    ).toBe(409);
    const capabilities = await handles.app.request("/api/auth/capabilities");
    expect(await capabilities.json()).toMatchObject({ registrationOpen: false });
    expect(
      (
        await post("/api/auth/sign-up/email", {
          email: `stranger-${stamp}@example.test`,
          password,
          name: "Stranger",
        })
      ).status,
    ).toBe(400);
  });

  it("replaces older setup links, and deactivation cancels unused ones", async () => {
    const user = await provision("links");
    const replacement = await rpc("issuePasswordLink", { userId: user.id }, ownerCookie);
    expect(replacement.status).toBe(200);
    const { json: link } = (await replacement.json()) as { json: AdminUserSetupLink };
    expect((await reset(user.link)).status).toBe(400);
    expect((await rpc("setActive", { userId: user.id, active: false }, ownerCookie)).status).toBe(
      200,
    );
    expect((await reset(link)).status).toBe(400);
  });

  it("revokes sessions and can deactivate and reactivate a member", async () => {
    const user = await provision("session");
    expect((await reset(user.link)).status).toBe(200);
    const old = await signIn(user.email);
    expect((await rpc("revokeSessions", { userId: user.id }, ownerCookie)).status).toBe(200);
    expect((await rpc("list", { status: "all" }, old)).status).toBe(401);
    const session = await signIn(user.email);
    expect((await rpc("setActive", { userId: user.id, active: false }, ownerCookie)).status).toBe(
      200,
    );
    expect((await rpc("list", { status: "all" }, session)).status).toBe(401);
    expect((await post("/api/auth/sign-in/email", { email: user.email, password })).status).toBe(
      403,
    );
    expect((await rpc("setActive", { userId: user.id, active: true }, ownerCookie)).status).toBe(
      200,
    );
    await signIn(user.email);
  });

  it("lets only an account administrator limit a member, and blocks a running computer", async () => {
    const member = await provision("limited");
    const limits = { dailyTokenLimit: 5_000, computerNetwork: "offline" };
    const input = { userId: member.id, ...limits };
    expect((await rpc("setLimits", input, outsiderCookie)).status).toBe(403);
    expect((await rpc("setLimits", { ...input, userId: "missing" }, ownerCookie)).status).toBe(404);
    const save = async () => {
      const response = await rpc("setLimits", input, ownerCookie);
      expect(response.status).toBe(200);
      return ((await response.json()) as { json: RpcOutput<"adminUsers/setLimits"> }).json;
    };
    expect(await save()).toEqual({ pending: 0 });
    const list = await rpc("list", { status: "all", search: member.email }, ownerCookie);
    const { json } = (await list.json()) as { json: RpcOutput<"adminUsers/list"> };
    expect(json.users[0]?.limits).toEqual({ ...limits, tokensToday: 0 });

    // This deployment's provider cannot limit a network, so a running computer is reported.
    const { spaceId } = await db.spaceMember.findFirstOrThrow({ where: { userId: member.id } });
    await db.computer.create({
      data: {
        spaceId,
        userId: member.id,
        scopeKey: `limited-${stamp}`,
        homeKey: `limited-${stamp}`,
        kind: "fake",
        providerRef: "fake",
        state: "running",
      },
    });
    expect(await save()).toEqual({ pending: 1 });
  });

  it("requires deactivation and the matching email for permanent deletion", async () => {
    const user = await provision("delete");
    const remove = (confirmEmail: string) =>
      rpc("remove", { userId: user.id, confirmEmail }, ownerCookie);
    expect((await remove(user.email)).status).toBe(409);
    expect((await rpc("setActive", { userId: user.id, active: false }, ownerCookie)).status).toBe(
      200,
    );
    expect((await remove(owner)).status).toBe(400);
    expect((await remove(user.email)).status).toBe(200);
    expect(await db.user.count({ where: { id: user.id } })).toBe(0);
  });
});
