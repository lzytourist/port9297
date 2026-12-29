import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as cognito from "@/server/services/cognito";

let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

describe("Cognito user pools and identity pools against aws-emulator", () => {
  it("signs a user in with real JWTs and issues identity pool credentials", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    const { id: poolId } = await cognito.createUserPool(t, {
      name: "it-users",
      autoVerifyEmail: true,
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(poolId).toMatch(/^us-east-1_/);

    await cognito.createResourceServer(t, {
      poolId,
      identifier: "https://api.it.local",
      name: "ItApi",
      scopes: [{ name: "read", description: "Read" }],
    });
    const client = await cognito.createUserPoolClient(t, {
      poolId,
      name: "web",
      generateSecret: false,
      authFlows: ["ALLOW_USER_PASSWORD_AUTH", "ALLOW_REFRESH_TOKEN_AUTH"],
      oauthFlows: [],
      oauthScopes: [],
      callbackUrls: [],
    });
    expect(client.clientId).toBeTruthy();

    await cognito.createGroup(t, { poolId, name: "admins", description: "Admins", precedence: 1 });
    await cognito.createUser(t, { poolId, username: "alice", email: "alice@it.local", password: "Password123!" });
    await cognito.updateUser(t, { poolId, username: "alice", kind: "add-group", group: "admins" });

    const users = await cognito.listUsers(t, poolId);
    expect(users.find((u) => u.username === "alice")?.groups).toContain("admins");

    const signIn = await cognito.testSignIn(t, { clientId: client.clientId, username: "alice", password: "Password123!" });
    expect(signIn.idToken).toBeTruthy();
    expect(signIn.idClaims?.["cognito:username"]).toBe("alice");
    expect(signIn.idClaims?.["cognito:groups"]).toEqual(["admins"]);
    expect(signIn.idClaims?.aud).toBe(client.clientId);
    expect(String(signIn.idClaims?.iss)).toContain(poolId);

    const details = await cognito.getUserPool(t, poolId);
    expect(details.clients).toHaveLength(1);
    expect(details.resourceServers[0]?.identifier).toBe("https://api.it.local");
    expect(details.tags).toContainEqual({ key: "Env", value: "Test" });

    // Identity pool: roles are needed before credentials are issued.
    const { id: identityPoolId } = await cognito.createIdentityPool(t, {
      name: "it_identity",
      allowUnauthenticated: true,
      userPoolId: poolId,
      clientId: client.clientId,
      autoCreateRoles: true,
      tags: [],
    });
    const idp = await cognito.getIdentityPool(t, identityPoolId);
    expect(idp.authenticatedRoleArn).toContain(":role/");
    expect(idp.providers[0]?.clientId).toBe(client.clientId);

    const guest = await cognito.testGetCredentials(t, { identityPoolId });
    expect(guest.accessKeyId).toBeTruthy();
    const authed = await cognito.testGetCredentials(t, { identityPoolId, userPoolId: poolId, idToken: signIn.idToken });
    expect(authed.accessKeyId).toBeTruthy();
    expect(authed.authenticated).toBe(true);

    expect(await cognito.getPoolMetrics(t, poolId, client.clientId)).toHaveLength(4);

    await cognito.deleteIdentityPool(t, identityPoolId);
    await cognito.deleteUserPoolClient(t, poolId, client.clientId);
    await cognito.deleteUserPool(t, poolId);

    const calls = listCalls({ port });
    const call = calls.find((c) => c.service === "cognito-idp" && c.operation === "CreateUserPool");
    expect(call?.snippets.cli).toContain("aws cognito-idp create-user-pool");
    expect(calls.some((c) => c.service === "cognito-identity")).toBe(true);
  }, 60_000);
});
