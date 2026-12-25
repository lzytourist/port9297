import { describe, expect, it } from "vitest";
import {
  builtSchedule,
  createSecretError,
  createStepError,
  databaseError,
  databaseString,
  defaultCreateSecretForm,
  defaultDatabaseForm,
  defaultRotationForm,
  policyError,
  replicasError,
  rotationError,
  rotationFormFrom,
  scheduleLabel,
  secretNameError,
  tagsError,
  valueError,
  valueFormFrom,
  valueString,
  waitingPeriodError,
} from "@/lib/secrets";

const FN = "arn:aws:lambda:us-east-1:000000000000:function:rotate";

describe("secret names", () => {
  it("allows the console's characters", () => {
    expect(secretNameError("prod/app+db=1.x@y_z-w")).toBeNull();
    expect(secretNameError("")).toMatch(/Enter/);
    expect(secretNameError("bad name")).toMatch(/Use only/);
    expect(secretNameError("a".repeat(513))).toMatch(/512/);
    expect(secretNameError("app-abc123")).toMatch(/six characters/);
  });
});

describe("secret value", () => {
  it("stores key/value pairs as JSON and reads them back", () => {
    const v = { mode: "kv" as const, pairs: [{ key: "user", value: "admin" }, { key: "pass", value: "p" }], text: "" };
    expect(valueString(v)).toBe('{"user":"admin","pass":"p"}');
    expect(valueFormFrom(valueString(v)).pairs).toEqual(v.pairs);
  });
  it("shows anything else as plaintext", () => {
    expect(valueFormFrom("hello").mode).toBe("plaintext");
    expect(valueFormFrom('{"nested":{"a":1}}').mode).toBe("plaintext");
    expect(valueFormFrom("[1,2]").mode).toBe("plaintext");
    expect(valueFormFrom("{}").mode).toBe("plaintext");
  });
  it("checks keys and size", () => {
    expect(valueError({ mode: "kv", pairs: [{ key: "", value: "" }], text: "" })).toMatch(/at least one key/);
    expect(valueError({ mode: "kv", pairs: [{ key: "a", value: "" }, { key: "a", value: "" }], text: "" })).toMatch(/once/);
    expect(valueError({ mode: "plaintext", pairs: [], text: "" })).toMatch(/Enter/);
    expect(valueError({ mode: "plaintext", pairs: [], text: "x".repeat(65537) })).toMatch(/65,536/);
  });
});

describe("database credentials", () => {
  it("builds the rotation template structure", () => {
    const d = { ...defaultDatabaseForm(), username: "u", password: "p", host: "h", port: "5432", engine: "postgres" as const };
    expect(JSON.parse(databaseString(d))).toEqual({ username: "u", password: "p", engine: "postgres", host: "h", port: 5432 });
    expect(databaseError(d)).toBeNull();
    expect(databaseError({ ...d, port: "70000" })).toMatch(/port/);
  });
});

describe("rotation", () => {
  const on = { ...defaultRotationForm(), enabled: true, functionArn: FN };
  it("builds schedules", () => {
    expect(builtSchedule({ unit: "hours", every: "4" })).toBe("rate(4 hours)");
    expect(builtSchedule({ unit: "days", every: "1" })).toBe("rate(1 day)");
    expect(builtSchedule({ unit: "weeks", every: "2" })).toBe("rate(14 days)");
    expect(builtSchedule({ unit: "months", every: "3" })).toBe("cron(0 0 1 */3 ? *)");
  });
  it("checks the form", () => {
    expect(rotationError(defaultRotationForm())).toBeNull();
    expect(rotationError(on)).toBeNull();
    expect(rotationError({ ...on, unit: "hours", every: "2" })).toMatch(/four hours/);
    expect(rotationError({ ...on, mode: "expression", expression: "every day" })).toMatch(/rate\(\) or cron\(\)/);
    expect(rotationError({ ...on, window: "30m" })).toMatch(/hours/);
    expect(rotationError({ ...on, functionArn: "" })).toMatch(/rotation function/);
  });
  it("reads the current configuration back", () => {
    const from = (e: string) => rotationFormFrom({ rotationEnabled: true, rotationRules: { ScheduleExpression: e, Duration: "2h" }, rotationLambdaArn: FN });
    expect(from("rate(4 hours)")).toMatchObject({ unit: "hours", every: "4", window: "2h", functionArn: FN, rotateImmediately: false });
    expect(from("rate(14 days)")).toMatchObject({ unit: "days", every: "14" });
    expect(rotationFormFrom({ rotationEnabled: false }).rotateImmediately).toBe(true);
    expect(from("cron(0 0 1 */3 ? *)")).toMatchObject({ unit: "months", every: "3" });
    expect(from("cron(0 8 * * ? *)")).toMatchObject({ mode: "expression", expression: "cron(0 8 * * ? *)" });
    expect(rotationFormFrom({ rotationEnabled: true, rotationRules: { AutomaticallyAfterDays: 10 } })).toMatchObject({ unit: "days", every: "10" });
  });
  it("labels schedules", () => {
    expect(scheduleLabel({ ScheduleExpression: "rate(1 day)" })).toBe("Every 1 day");
    expect(scheduleLabel({ ScheduleExpression: "rate(30 days)" })).toBe("Every 30 days");
    expect(scheduleLabel({ ScheduleExpression: "cron(0 8 * * ? *)" })).toBe("cron(0 8 * * ? *)");
    expect(scheduleLabel(undefined)).toBe("-");
  });
});

describe("store a new secret", () => {
  const ok = { ...defaultCreateSecretForm(), name: "app/db", value: { mode: "kv" as const, pairs: [{ key: "a", value: "b" }], text: "" } };
  it("checks each step", () => {
    expect(createSecretError(ok, "us-east-1")).toBeNull();
    expect(createStepError(defaultCreateSecretForm(), 0, "us-east-1")).toMatch(/at least one key/);
    expect(createStepError({ ...ok, name: "" }, 1, "us-east-1")).toMatch(/name/);
    expect(createStepError({ ...ok, policy: "{" }, 1, "us-east-1")).toMatch(/JSON/);
    expect(createStepError({ ...ok, replicas: [{ region: "us-east-1", kmsKeyId: "" }] }, 1, "us-east-1")).toMatch(/another Region/);
    expect(createStepError({ ...ok, rotation: { ...defaultRotationForm(), enabled: true } }, 2, "us-east-1")).toMatch(/rotation function/);
  });
  it("checks tags, policies, replicas and the waiting period", () => {
    expect(tagsError([{ key: "aws:x", value: "" }])).toMatch(/aws:/);
    expect(policyError("")).toBeNull();
    expect(policyError("[]")).toMatch(/object/);
    expect(replicasError([{ region: "eu-west-1", kmsKeyId: "" }, { region: "eu-west-1", kmsKeyId: "" }], "us-east-1")).toMatch(/once/);
    expect(waitingPeriodError("7")).toBeNull();
    expect(waitingPeriodError("6")).toMatch(/7 and 30/);
    expect(waitingPeriodError("31")).toMatch(/7 and 30/);
  });
});
