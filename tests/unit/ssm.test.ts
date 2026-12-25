import { describe, expect, it } from "vitest";
import {
  defaultParameterForm,
  defaultPolicies,
  labelError,
  labelsError,
  parameterFormError,
  parameterNameError,
  policiesError,
  policiesFrom,
  policiesJson,
} from "@/lib/ssm";

const now = new Date("2026-12-25T00:00:00Z");

describe("parameter names", () => {
  it("accepts names and hierarchies", () => {
    expect(parameterNameError("db-url")).toBeNull();
    expect(parameterNameError("/dev/app/db.url_1")).toBeNull();
  });
  it("rejects what Parameter Store rejects", () => {
    expect(parameterNameError("")).toMatch(/Enter/);
    expect(parameterNameError("dev/app")).toMatch(/forward slash/);
    expect(parameterNameError("/aws/x")).toMatch(/aws or ssm/);
    expect(parameterNameError("SSMthing")).toMatch(/aws or ssm/);
    expect(parameterNameError("/a b")).toMatch(/Use only/);
    expect(parameterNameError("/a//b")).toMatch(/Each level/);
    expect(parameterNameError("/" + Array.from({ length: 16 }, (_, i) => `l${i}`).join("/"))).toMatch(/15 levels/);
  });
});

describe("the parameter form", () => {
  const form = { ...defaultParameterForm(), name: "/app/url", value: "x" };
  it("passes a plain parameter", () => expect(parameterFormError(form, true, now)).toBeNull());
  it("limits the value by tier", () => {
    expect(parameterFormError({ ...form, value: "a".repeat(4097) }, true, now)).toMatch(/Advanced tier/);
    expect(parameterFormError({ ...form, tier: "Advanced", value: "a".repeat(4097) }, true, now)).toBeNull();
  });
  it("checks StringList items and AMI IDs", () => {
    expect(parameterFormError({ ...form, type: "StringList", value: "a,,b" }, true, now)).toMatch(/empty items/);
    expect(parameterFormError({ ...form, dataType: "aws:ec2:image", value: "nope" }, true, now)).toMatch(/AMI ID/);
    expect(parameterFormError({ ...form, dataType: "aws:ec2:image", value: "ami-12345678" }, true, now)).toBeNull();
  });
  it("needs the Advanced tier for policies", () => {
    const policies = { ...defaultPolicies(), noChangeNotification: { enabled: true, after: "20", unit: "Days" as const } };
    expect(parameterFormError({ ...form, policies }, true, now)).toMatch(/Advanced tier/);
    expect(parameterFormError({ ...form, tier: "Advanced", policies }, true, now)).toBeNull();
  });
  it("skips the name when editing", () => expect(parameterFormError({ ...form, name: "" }, false, now)).toBeNull());
});

describe("parameter policies", () => {
  it("round-trips through JSON", () => {
    const p = {
      expiration: { enabled: true, date: "2027-12-02", time: "21:34" },
      expirationNotification: { enabled: true, before: "15", unit: "Days" as const },
      noChangeNotification: { enabled: true, after: "5", unit: "Hours" as const },
    };
    const json = JSON.parse(policiesJson(p));
    expect(json[0]).toEqual({ Type: "Expiration", Version: "1.0", Attributes: { Timestamp: "2027-12-02T21:34:00.000Z" } });
    expect(policiesFrom(json.map((x: { Type: string }) => ({ type: x.Type, text: JSON.stringify(x) })))).toEqual(p);
  });
  it("checks the values", () => {
    const d = defaultPolicies();
    expect(policiesError({ ...d, expiration: { enabled: true, date: "2020-01-01", time: "00:00" } }, now)).toMatch(/future/);
    expect(policiesError({ ...d, expirationNotification: { enabled: true, before: "15", unit: "Days" } }, now)).toMatch(/needs an expiration/);
    expect(policiesError({ ...d, noChangeNotification: { enabled: true, after: "0", unit: "Days" } }, now)).toMatch(/whole number/);
  });
});

describe("labels", () => {
  it("follows the label rules", () => {
    expect(labelError("stable")).toBeNull();
    expect(labelError("1st")).toMatch(/number/);
    expect(labelError("awsLabel")).toMatch(/aws or ssm/);
    expect(labelError("a b")).toMatch(/Use only/);
    expect(labelsError(["a", "a"])).toMatch(/only once/);
    expect(labelsError(Array.from({ length: 11 }, (_, i) => `l${i}`))).toMatch(/10 labels/);
  });
});
