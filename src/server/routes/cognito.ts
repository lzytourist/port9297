import { HttpError, readJson, route, targetOf } from "@/server/http";
import { obj } from "@/server/routes/sqs";
import { clientFormError, identityPoolFormError, userFormError, userPoolFormError, type TagPair } from "@/lib/cognito";
import {
  createGroup,
  createIdentityPool,
  createResourceServer,
  createUser,
  createUserPool,
  createUserPoolClient,
  deleteGroup,
  deleteIdentityPool,
  deleteResourceServer,
  deleteUserPool,
  deleteUserPoolClient,
  getIdentityPool,
  getPoolMetrics,
  getUserPool,
  listGroups,
  listIdentityPools,
  listUserPools,
  listUsers,
  setIdentityPoolRoles,
  testGetCredentials,
  testSignIn,
  updateIdentityPool,
  updateUser,
  updateUserPool,
} from "@/server/services/cognito";

const bad = (m: string) => new HttpError(400, "ValidationException", m);
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown) =>
  (Array.isArray(v) ? v : []).filter((s): s is string => typeof s === "string").map((s) => s.trim()).filter(Boolean);
const need = (v: string, label: string) => {
  if (!v) throw bad(`Specify ${label}.`);
  return v;
};
const check = (problem: string | null) => {
  if (problem) throw bad(problem);
};
export const tagsOf = (v: unknown): TagPair[] =>
  (Array.isArray(v) ? v : [])
    .map((x) => ({ key: str(obj(x).key), value: typeof obj(x).value === "string" ? (obj(x).value as string) : "" }))
    .filter((x) => Boolean(x.key));

export function param(request: Request, key: string, label: string): string {
  return need(new URL(request.url).searchParams.get(key)?.trim() ?? "", label);
}

// ---------- user pools ----------

export const userPoolsGET = route(async (request) => Response.json(await listUserPools(targetOf(request))));

export const userPoolsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  check(userPoolFormError({ name: str(b.name) }));
  return Response.json(
    await createUserPool(t, { name: str(b.name), autoVerifyEmail: b.autoVerifyEmail !== false, tags: tagsOf(b.tags) }),
    { status: 201 },
  );
});

export const userPoolGET = route(async (request) => {
  const t = targetOf(request);
  const id = param(request, "id", "a user pool ID");
  const url = new URL(request.url);
  if (url.searchParams.get("users") === "1") return Response.json(await listUsers(t, id));
  if (url.searchParams.get("groups") === "1") return Response.json(await listGroups(t, id));
  if (url.searchParams.get("metrics") === "1") {
    return Response.json(await getPoolMetrics(t, id, url.searchParams.get("clientId") ?? undefined));
  }
  return Response.json(await getUserPool(t, id));
});

export const userPoolPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const poolId = need(str(b.id), "a user pool ID");
  const kind = str(b.kind);
  const ok = () => Response.json({ ok: true });

  switch (kind) {
    case "tags":
      await updateUserPool(t, { id: poolId, kind: "tags", tags: tagsOf(b.tags) });
      return ok();
    case "create-domain":
      await updateUserPool(t, { id: poolId, kind: "create-domain", domain: need(str(b.domain), "a domain prefix") });
      return ok();
    case "delete-domain":
      await updateUserPool(t, { id: poolId, kind: "delete-domain", domain: need(str(b.domain), "a domain") });
      return ok();
    case "create-client": {
      check(clientFormError({ name: str(b.name) }));
      return Response.json(
        await createUserPoolClient(t, {
          poolId,
          name: str(b.name),
          generateSecret: b.generateSecret === true,
          authFlows: strs(b.authFlows),
          oauthFlows: strs(b.oauthFlows),
          oauthScopes: strs(b.oauthScopes),
          callbackUrls: strs(b.callbackUrls),
        }),
        { status: 201 },
      );
    }
    case "delete-client":
      await deleteUserPoolClient(t, poolId, need(str(b.clientId), "a client ID"));
      return ok();
    case "create-resource-server": {
      const scopes = (Array.isArray(b.scopes) ? b.scopes : [])
        .map((s) => ({ name: str(obj(s).name), description: str(obj(s).description) }))
        .filter((s) => Boolean(s.name));
      await createResourceServer(t, {
        poolId,
        identifier: need(str(b.identifier), "a resource server identifier"),
        name: need(str(b.name), "a resource server name"),
        scopes,
      });
      return ok();
    }
    case "delete-resource-server":
      await deleteResourceServer(t, poolId, need(str(b.identifier), "an identifier"));
      return ok();
    case "create-user": {
      check(userFormError({ username: str(b.username), password: str(b.password) || undefined }));
      await createUser(t, {
        poolId,
        username: str(b.username),
        email: str(b.email) || undefined,
        password: str(b.password) || undefined,
      });
      return ok();
    }
    case "user-action": {
      const username = need(str(b.username), "a username");
      const action = str(b.action);
      if (action === "set-password") {
        const password = str(b.password);
        check(userFormError({ username, password }));
        await updateUser(t, { poolId, username, kind: "set-password", password });
      } else if (action === "add-group" || action === "remove-group") {
        await updateUser(t, { poolId, username, kind: action, group: need(str(b.group), "a group") });
      } else if (["enable", "disable", "reset-password", "delete"].includes(action)) {
        await updateUser(t, { poolId, username, kind: action as "enable" | "disable" | "reset-password" | "delete" });
      } else {
        throw bad("Unknown user action.");
      }
      return ok();
    }
    case "create-group":
      await createGroup(t, {
        poolId,
        name: need(str(b.name), "a group name"),
        description: str(b.description) || undefined,
        precedence: typeof b.precedence === "number" ? b.precedence : undefined,
      });
      return ok();
    case "delete-group":
      await deleteGroup(t, poolId, need(str(b.name), "a group name"));
      return ok();
    case "test-signin":
      return Response.json(
        await testSignIn(t, {
          clientId: need(str(b.clientId), "an app client"),
          username: need(str(b.username), "a username"),
          password: need(typeof b.password === "string" ? b.password : "", "a password"),
        }),
      );
    default:
      throw bad("Unknown user pool action.");
  }
});

export const userPoolDELETE = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  await deleteUserPool(t, need(str(b.id), "a user pool ID"));
  return Response.json({ ok: true });
});

// ---------- identity pools ----------

export const identityPoolsGET = route(async (request) => Response.json(await listIdentityPools(targetOf(request))));

export const identityPoolsPOST = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  check(identityPoolFormError({ name: str(b.name) }));
  return Response.json(
    await createIdentityPool(t, {
      name: str(b.name),
      allowUnauthenticated: b.allowUnauthenticated === true,
      userPoolId: str(b.userPoolId) || undefined,
      clientId: str(b.clientId) || undefined,
      autoCreateRoles: b.autoCreateRoles !== false,
      tags: tagsOf(b.tags),
    }),
    { status: 201 },
  );
});

export const identityPoolGET = route(async (request) =>
  Response.json(await getIdentityPool(targetOf(request), param(request, "id", "an identity pool ID"))),
);

export const identityPoolPATCH = route(async (request) => {
  const t = targetOf(request);
  const b = obj(await readJson<unknown>(request));
  const id = need(str(b.id), "an identity pool ID");
  const kind = str(b.kind);
  if (kind === "tags") {
    await updateIdentityPool(t, { id, kind: "tags", tags: tagsOf(b.tags) });
  } else if (kind === "allow-unauthenticated") {
    await updateIdentityPool(t, { id, kind: "allow-unauthenticated", value: b.value === true });
  } else if (kind === "roles") {
    await setIdentityPoolRoles(t, {
      id,
      authenticatedRoleArn: str(b.authenticatedRoleArn) || undefined,
      unauthenticatedRoleArn: str(b.unauthenticatedRoleArn) || undefined,
      autoCreate: b.autoCreate === true,
    });
  } else if (kind === "test-credentials") {
    return Response.json(
      await testGetCredentials(t, {
        identityPoolId: id,
        userPoolId: str(b.userPoolId) || undefined,
        idToken: str(b.idToken) || undefined,
      }),
    );
  } else {
    throw bad("Unknown identity pool action.");
  }
  return Response.json({ ok: true });
});

export const identityPoolDELETE = route(async (request) => {
  const b = obj(await readJson<unknown>(request));
  await deleteIdentityPool(targetOf(request), need(str(b.id), "an identity pool ID"));
  return Response.json({ ok: true });
});
