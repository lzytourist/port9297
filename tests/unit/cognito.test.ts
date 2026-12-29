import { describe, expect, it } from "vitest";
import {
  clientFormError,
  decodeJwt,
  identityPoolFormError,
  identityPoolTrustPolicy,
  issuerFor,
  poolIdFromArn,
  providerNameFor,
  userFormError,
  userPoolFormError,
  userStatusIndicator,
} from "@/lib/cognito";

describe("Cognito helpers", () => {
  it("decodes JWT claims and builds issuer / provider names", () => {
    const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const jwt = `${enc({ alg: "RS256" })}.${enc({ sub: "u1", "cognito:groups": ["admins"] })}.sig`;
    const d = decodeJwt(jwt);
    expect(d?.header.alg).toBe("RS256");
    expect(d?.claims["cognito:groups"]).toEqual(["admins"]);
    expect(decodeJwt("nope")).toBeNull();
    expect(issuerFor(9297, "us-east-1_abc")).toBe("https://127.0.0.1:9297/us-east-1_abc");
    expect(providerNameFor("us-east-1", "us-east-1_abc")).toBe("cognito-idp.us-east-1.amazonaws.com/us-east-1_abc");
    expect(poolIdFromArn("arn:aws:cognito-idp:us-east-1:0:userpool/us-east-1_abc")).toBe("us-east-1_abc");
  });

  it("maps user status and validates forms", () => {
    expect(userStatusIndicator("CONFIRMED", true).type).toBe("success");
    expect(userStatusIndicator("CONFIRMED", false).label).toBe("Disabled");
    expect(userStatusIndicator("FORCE_CHANGE_PASSWORD", true).type).toBe("warning");
    expect(userPoolFormError({ name: "" })).toBeTruthy();
    expect(userPoolFormError({ name: "users" })).toBeNull();
    expect(clientFormError({ name: " " })).toBeTruthy();
    expect(userFormError({ username: "alice", password: "short" })).toBeTruthy();
    expect(userFormError({ username: "alice", password: "Password123!" })).toBeNull();
    expect(identityPoolFormError({ name: "bad/name" })).toBeTruthy();
    expect(identityPoolFormError({ name: "demo_pool" })).toBeNull();
  });

  it("builds identity pool trust policies", () => {
    const p = identityPoolTrustPolicy("us-east-1:abc", "authenticated");
    expect(p.Statement[0].Principal.Federated).toBe("cognito-identity.amazonaws.com");
    expect(p.Statement[0].Condition.StringEquals["cognito-identity.amazonaws.com:aud"]).toBe("us-east-1:abc");
    expect(p.Statement[0].Condition["ForAnyValue:StringLike"]["cognito-identity.amazonaws.com:amr"]).toBe("authenticated");
  });
});
