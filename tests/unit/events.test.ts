import { describe, expect, it } from "vitest";
import {
  busNameError,
  defaultReplayForm,
  defaultRuleForm,
  defaultTarget,
  entryError,
  defaultEntry,
  eventPatternError,
  patternFormFrom,
  patternFromForm,
  replayFormError,
  ruleArn,
  ruleFormFrom,
  ruleNameError,
  ruleStepError,
  scheduleError,
  scheduleExpression,
  scheduleFormFrom,
  scheduleLabel,
  targetError,
  targetFormFrom,
} from "@/lib/events";

describe("names", () => {
  it("checks event bus names", () => {
    expect(busNameError("orders")).toBeNull();
    expect(busNameError("default")).toMatch(/taken/);
    expect(busNameError("aws.x")).toMatch(/aws\./);
    expect(busNameError("a b")).toMatch(/Use only/);
  });
  it("checks rule names", () => {
    expect(ruleNameError("order-placed_1.x")).toBeNull();
    expect(ruleNameError("a/b")).toMatch(/Use only/);
    expect(ruleNameError("x".repeat(65))).toMatch(/64/);
  });
  it("builds rule ARNs like EventBridge", () => {
    expect(ruleArn("default", "r", "us-east-1")).toBe("arn:aws:events:us-east-1:000000000000:rule/r");
    expect(ruleArn("app", "r", "us-east-1")).toBe("arn:aws:events:us-east-1:000000000000:rule/app/r");
  });
});

describe("event patterns", () => {
  it("builds a pattern from the form", () => {
    const p = { method: "form" as const, sources: "shop, billing", detailTypes: "OrderPlaced", json: "" };
    expect(JSON.parse(patternFromForm(p))).toEqual({ source: ["shop", "billing"], "detail-type": ["OrderPlaced"] });
  });
  it("opens simple patterns in the form, others in the JSON editor", () => {
    expect(patternFormFrom('{"source":["a"],"detail-type":["b"]}').method).toBe("form");
    expect(patternFormFrom('{"detail":{"amount":[{"numeric":[">",1]}]}}').method).toBe("json");
  });
  it("rejects empty or broken patterns", () => {
    expect(eventPatternError("{}")).toMatch(/at least one field/);
    expect(eventPatternError("[1]")).toMatch(/JSON object/);
    expect(eventPatternError("{")).toMatch(/valid JSON/);
  });
});

describe("schedules", () => {
  it("uses the singular unit only for 1", () => {
    expect(scheduleExpression({ mode: "rate", value: "1", unit: "minutes", cron: "" })).toBe("rate(1 minute)");
    expect(scheduleExpression({ mode: "rate", value: "5", unit: "hours", cron: "" })).toBe("rate(5 hours)");
  });
  it("reads expressions back", () => {
    expect(scheduleFormFrom("rate(1 day)")).toMatchObject({ mode: "rate", value: "1", unit: "days" });
    expect(scheduleFormFrom("cron(0 12 * * ? *)")).toMatchObject({ mode: "cron", cron: "0 12 * * ? *" });
    expect(scheduleLabel("rate(1 minute)")).toBe("Every minute");
    expect(scheduleLabel("rate(5 minutes)")).toBe("Every 5 minutes");
  });
  it("checks cron expressions", () => {
    expect(scheduleError({ mode: "cron", value: "", unit: "minutes", cron: "0 12 * * *" })).toMatch(/six fields/);
    expect(scheduleError({ mode: "cron", value: "", unit: "minutes", cron: "0 12 * * MON *" })).toMatch(/\?/);
    expect(scheduleError({ mode: "rate", value: "0", unit: "minutes", cron: "" })).toMatch(/1 or more/);
  });
});

describe("targets", () => {
  const q = "arn:aws:sqs:us-east-1:000000000000:";
  it("needs a resource, a group ID for FIFO queues and valid input settings", () => {
    expect(targetError(defaultTarget(), 0)).toMatch(/choose a lambda function/);
    expect(targetError({ ...defaultTarget(), service: "sqs", arn: `${q}a.fifo` }, 0)).toMatch(/message group ID/);
    const t = { ...defaultTarget(), arn: "arn:aws:lambda:us-east-1:000000000000:function:f" };
    expect(targetError(t, 0)).toBeNull();
    expect(targetError({ ...t, input: { ...t.input, mode: "constant", constant: "{" } }, 0)).toMatch(/valid JSON/);
    expect(targetError({ ...t, input: { ...t.input, mode: "transformer", pathsMap: '{"a":"detail"}' } }, 0)).toMatch(/JSON path/);
    expect(targetError({ ...t, retry: { hours: "25", minutes: "0", attempts: "1" } }, 0)).toMatch(/24 hours/);
    expect(targetError({ ...t, dlq: { enabled: true, arn: `${q}d.fifo` } }, 0)).toMatch(/standard queue/);
  });
  it("round-trips a target's settings", () => {
    const f = targetFormFrom({
      id: "t1",
      arn: `${q}a`,
      inputTransformer: { pathsMap: { id: "$.id" }, template: '"<id>"' },
      retry: { maximumAgeSeconds: 5400, maximumAttempts: 3 },
      deadLetterArn: `${q}dlq`,
    });
    expect(f).toMatchObject({ id: "t1", service: "sqs", input: { mode: "transformer", template: '"<id>"' }, retry: { hours: "1", minutes: "30", attempts: "3" }, dlq: { enabled: true } });
    expect(targetFormFrom({ id: "b", arn: "arn:aws:events:us-east-1:000000000000:event-bus/x", roleArn: "arn:aws:iam::000000000000:role/r" })).toMatchObject({ kind: "bus", role: { mode: "existing" } });
  });
});

describe("rules", () => {
  it("allows schedules only on the default bus", () => {
    expect(ruleStepError({ ...defaultRuleForm("app"), name: "r", type: "schedule" }, 0, true)).toMatch(/default event bus/);
  });
  it("limits targets", () => {
    const t = { ...defaultTarget(), arn: "arn:aws:lambda:us-east-1:000000000000:function:f" };
    expect(ruleStepError({ ...defaultRuleForm(), targets: Array(6).fill(t) }, 2, true)).toMatch(/up to 5/);
  });
  it("opens a scheduled rule for editing", () => {
    const f = ruleFormFrom({ name: "tick", arn: "", bus: "default", description: "", state: "DISABLED", scheduleExpression: "rate(5 minutes)", targets: [], tags: [] });
    expect(f).toMatchObject({ type: "schedule", enabled: false, schedule: { value: "5", unit: "minutes" } });
  });
});

describe("events and replays", () => {
  it("checks entries", () => {
    expect(entryError({ ...defaultEntry(), source: "aws.s3", detailType: "x" }, 0)).toMatch(/reserved/);
    expect(entryError({ ...defaultEntry(), source: "shop", detailType: "x", detail: "[]" }, 0)).toMatch(/JSON object/);
    expect(entryError({ ...defaultEntry(), source: "shop", detailType: "x" }, 0)).toBeNull();
  });
  it("checks the replay time frame", () => {
    const now = new Date("2026-12-25T12:00:00Z");
    const f = { ...defaultReplayForm(now, "orders"), name: "r1" };
    expect(replayFormError(f, now)).toBeNull();
    expect(replayFormError({ ...f, end: f.start }, now)).toMatch(/after the start/);
    expect(replayFormError({ ...f, allRules: false }, now)).toMatch(/at least one rule/);
  });
});
