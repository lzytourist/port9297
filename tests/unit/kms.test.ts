import { describe, expect, it } from "vitest";
import {
  accountsError,
  aliasError,
  buildKeyPolicy,
  canRotate,
  createStepError,
  defaultKeyForm,
  importError,
  keyPolicyOf,
  keySpecsFor,
  keyTypeLabel,
  parseKeyPolicy,
  policyError,
  rotationPeriodError,
  stateStatus,
  tagsError,
  toPem,
  waitingPeriodError,
} from "@/lib/kms";

const account = "000000000000";
const admin = "arn:aws:iam::000000000000:role/Admin";
const dev = "arn:aws:iam::000000000000:user/dev";
const symmetric = { account, usage: "ENCRYPT_DECRYPT" as const, spec: "SYMMETRIC_DEFAULT", origin: "AWS_KMS", multiRegion: false };

type Statement = { Sid: string; Action: string | string[]; Principal: { AWS: string | string[] }; Condition?: unknown };
const statements = (policy: string) => JSON.parse(policy).Statement as Statement[];
const sid = (policy: string, name: string) => statements(policy).find((s) => s.Sid === name);

describe("the console's key policy", () => {
  it("is only the account statement when no one is chosen", () => {
    const p = buildKeyPolicy(symmetric, { admins: [], allowAdminsDelete: true, users: [], accounts: [] });
    expect(statements(p).map((s) => s.Sid)).toEqual(["Enable IAM User Permissions"]);
    expect(JSON.parse(p).Id).toBe("key-consolepolicy-3");
  });

  it("adds administrators, key users and other accounts", () => {
    const p = buildKeyPolicy(symmetric, { admins: [admin], allowAdminsDelete: true, users: [dev], accounts: ["111122223333"] });
    expect(statements(p).map((s) => s.Sid)).toEqual(["Enable IAM User Permissions", "Allow access for Key Administrators", "Allow use of the key", "Allow attachment of persistent resources"]);
    expect(sid(p, "Allow access for Key Administrators")!.Action).toContain("kms:ScheduleKeyDeletion");
    expect(sid(p, "Allow use of the key")!.Principal.AWS).toEqual([dev, "arn:aws:iam::111122223333:root"]);
    expect(sid(p, "Allow use of the key")!.Action).toContain("kms:GenerateDataKey*");
    expect(sid(p, "Allow attachment of persistent resources")!.Condition).toEqual({ Bool: { "kms:GrantIsForAWSResource": "true" } });
  });

  it("leaves out deletion when administrators may not delete the key", () => {
    const p = buildKeyPolicy(symmetric, { admins: [admin], allowAdminsDelete: false, users: [], accounts: [] });
    const actions = sid(p, "Allow access for Key Administrators")!.Action;
    expect(actions).not.toContain("kms:ScheduleKeyDeletion");
    expect(actions).not.toContain("kms:CancelKeyDeletion");
  });

  it("adds import and multi-Region actions for those keys", () => {
    const p = buildKeyPolicy({ ...symmetric, origin: "EXTERNAL", multiRegion: true }, { admins: [admin], allowAdminsDelete: true, users: [], accounts: [] });
    expect(sid(p, "Allow access for Key Administrators")!.Action).toEqual(expect.arrayContaining(["kms:ImportKeyMaterial", "kms:ReplicateKey", "kms:UpdatePrimaryRegion"]));
  });

  it("gives key users the actions of the key's usage", () => {
    const users = { admins: [], allowAdminsDelete: true, users: [dev], accounts: [] };
    const actions = (usage: Parameters<typeof buildKeyPolicy>[0]["usage"], spec: string) => sid(buildKeyPolicy({ ...symmetric, usage, spec }, users), "Allow use of the key")!.Action;
    expect(actions("GENERATE_VERIFY_MAC", "HMAC_256")).toEqual(["kms:DescribeKey", "kms:GenerateMac", "kms:VerifyMac"]);
    expect(actions("SIGN_VERIFY", "RSA_2048")).toContain("kms:Sign");
    expect(actions("KEY_AGREEMENT", "ECC_NIST_P256")).toContain("kms:DeriveSharedSecret");
    expect(actions("ENCRYPT_DECRYPT", "RSA_2048")).toContain("kms:GetPublicKey");
  });

  it("reads back what it wrote, for the default view", () => {
    const perms = { admins: [admin], allowAdminsDelete: false, users: [dev], accounts: ["111122223333"] };
    expect(parseKeyPolicy(buildKeyPolicy(symmetric, perms), account)).toEqual(perms);
  });

  it("reads the API's default policy as no one chosen", () => {
    const api = JSON.stringify({ Version: "2012-10-17", Id: "key-default-1", Statement: [{ Sid: "Enable IAM User Permissions", Effect: "Allow", Principal: { AWS: `arn:aws:iam::${account}:root` }, Action: "kms:*", Resource: "*" }] });
    expect(parseKeyPolicy(api, account)).toEqual({ admins: [], allowAdminsDelete: true, users: [], accounts: [] });
  });

  it("has no default view for policies it didn't write", () => {
    const base = JSON.parse(buildKeyPolicy(symmetric, { admins: [admin], allowAdminsDelete: true, users: [], accounts: [] }));
    expect(parseKeyPolicy(JSON.stringify({ ...base, Statement: [...base.Statement, { Sid: "Custom", Effect: "Allow", Principal: { AWS: dev }, Action: "kms:Decrypt", Resource: "*" }] }), account)).toBeNull();
    expect(parseKeyPolicy(JSON.stringify({ ...base, Statement: base.Statement.slice(1) }), account)).toBeNull();
    expect(parseKeyPolicy("not json", account)).toBeNull();
  });
});

describe("create key", () => {
  it("offers the key specs of each usage", () => {
    expect(keySpecsFor("symmetric", "ENCRYPT_DECRYPT")).toEqual(["SYMMETRIC_DEFAULT"]);
    expect(keySpecsFor("symmetric", "GENERATE_VERIFY_MAC")).toContain("HMAC_512");
    expect(keySpecsFor("asymmetric", "KEY_AGREEMENT")).toEqual(["ECC_NIST_P256", "ECC_NIST_P384", "ECC_NIST_P521"]);
    expect(keySpecsFor("asymmetric", "SIGN_VERIFY")).toContain("ML_DSA_65");
    expect(keySpecsFor("asymmetric", "ENCAPSULATE_DECAPSULATE")).toContain("ML_KEM_768");
  });

  it("checks each step", () => {
    const f = defaultKeyForm();
    expect(createStepError(f, 0)).toBeNull();
    expect(createStepError({ ...f, origin: "EXTERNAL" }, 0)).toMatch(/imported key/);
    expect(createStepError({ ...f, type: "asymmetric", usage: "SIGN_VERIFY", spec: "HMAC_256" }, 0)).toMatch(/key spec/);
    expect(createStepError(f, 1)).toBe("Enter an alias.");
    expect(createStepError({ ...f, alias: "app" }, 1)).toBeNull();
    expect(createStepError({ ...f, accounts: ["123"] }, 3)).toMatch(/12 digits/);
    expect(createStepError({ ...f, policy: "{" }, 4)).toMatch(/valid JSON/);
  });

  it("uses the edited policy once there is one", () => {
    const f = { ...defaultKeyForm(), alias: "app" };
    expect(statements(keyPolicyOf(f, account))).toHaveLength(1);
    expect(keyPolicyOf({ ...f, policy: "{}" }, account)).toBe("{}");
  });
});

describe("checks", () => {
  it("checks aliases", () => {
    expect(aliasError("my-key/prod_1")).toBeNull();
    expect(aliasError("alias/my-key")).toBeNull();
    expect(aliasError("aws/s3")).toMatch(/reserved/);
    expect(aliasError("bad name")).toMatch(/only letters/);
  });

  it("checks periods, accounts, tags and policies", () => {
    expect(waitingPeriodError("7")).toBeNull();
    expect(waitingPeriodError("31")).not.toBeNull();
    expect(rotationPeriodError("90")).toBeNull();
    expect(rotationPeriodError("2561")).not.toBeNull();
    expect(accountsError(["111122223333", "111122223333"])).toMatch(/once/);
    expect(tagsError([{ key: "a", value: "" }, { key: "a", value: "b" }])).toMatch(/more than once/);
    expect(policyError("[]")).toMatch(/object/);
  });

  it("checks key material imports", () => {
    const now = new Date("2026-01-01T00:00:00Z");
    const f = { material: "AA==", token: "AA==", expires: false, validTo: "" };
    expect(importError(f, now)).toBeNull();
    expect(importError({ ...f, material: "" }, now)).toMatch(/wrapped key material/);
    expect(importError({ ...f, expires: true, validTo: "2026-06-01" }, now)).toBeNull();
    expect(importError({ ...f, expires: true, validTo: "2025-12-01" }, now)).toMatch(/future/);
    expect(importError({ ...f, expires: true, validTo: "2027-06-01" }, now)).toMatch(/365 days/);
  });
});

describe("labels", () => {
  it("names key types and states", () => {
    expect(keyTypeLabel("HMAC_256")).toBe("Symmetric");
    expect(keyTypeLabel("RSA_2048")).toBe("Asymmetric");
    expect(stateStatus("PendingDeletion")).toEqual({ type: "pending", label: "Pending deletion" });
    expect(canRotate({ keySpec: "SYMMETRIC_DEFAULT", origin: "EXTERNAL" })).toBe(false);
  });

  it("writes public keys as PEM", () => {
    const pem = toPem("A".repeat(100));
    expect(pem.split("\n")).toEqual(["-----BEGIN PUBLIC KEY-----", "A".repeat(64), "A".repeat(36), "-----END PUBLIC KEY-----", ""]);
  });
});
