import { describe, expect, it } from "vitest";
import {
  aliasError,
  configError,
  defaultMachine,
  definitionError,
  eventStep,
  formatDuration,
  inputError,
  nameError,
  stateRows,
  statesOf,
  taskPermissions,
  TEMPLATES,
  type HistoryEvent,
} from "@/lib/sfn";

const fn = "arn:aws:lambda:us-east-1:000000000000:function:hello";

describe("names, definitions and input", () => {
  it("checks names like the service", () => {
    expect(nameError("orders-flow_1")).toBeNull();
    expect(nameError("has space")).toMatch(/whitespace/);
    expect(nameError("a/b")).toMatch(/whitespace/);
    expect(nameError("x".repeat(81))).toMatch(/80/);
  });
  it("checks definitions", () => {
    expect(definitionError("{")).toMatch(/valid JSON/);
    expect(definitionError('{"States":{}}')).toMatch(/StartAt/);
    expect(definitionError('{"StartAt":"A","States":{"B":{"Type":"Pass","End":true}}}')).toMatch(/isn't in States/);
    for (const t of TEMPLATES) expect(definitionError(JSON.stringify(t.definition()))).toBeNull();
  });
  it("accepts empty or JSON input", () => {
    expect(inputError("")).toBeNull();
    expect(inputError('{"a":1}')).toBeNull();
    expect(inputError("{a}")).toMatch(/valid JSON/);
  });
});

describe("states and permissions", () => {
  const def = JSON.stringify({
    StartAt: "P",
    States: {
      P: {
        Type: "Parallel",
        Branches: [
          { StartAt: "L", States: { L: { Type: "Task", Resource: "arn:aws:states:::lambda:invoke", Parameters: { FunctionName: fn, "Payload.$": "$" }, End: true } } },
          { StartAt: "Q", States: { Q: { Type: "Task", Resource: "arn:aws:states:::sqs:sendMessage", Parameters: { QueueUrl: "https://sqs.us-east-1.amazonaws.com/000000000000/jobs", MessageBody: "x" }, End: true } } },
        ],
        Next: "T",
      },
      T: { Type: "Task", Resource: "arn:aws:states:::dynamodb:putItem", Parameters: { TableName: "orders", Item: {} }, Next: "S" },
      S: { Type: "Task", Resource: "arn:aws:states:::aws-sdk:s3:listBuckets", Parameters: {}, End: true },
    },
  });
  it("lists nested states with their resources", () => {
    const s = statesOf(def);
    expect(s.map((x) => [x.name, x.depth])).toEqual([["P", 0], ["L", 1], ["Q", 1], ["T", 0], ["S", 0]]);
    expect(s.find((x) => x.name === "L")?.resource).toBe(fn);
    expect(s.find((x) => x.name === "P")?.next).toEqual(["T"]);
  });
  it("scopes the new role's permissions to the definition", () => {
    const p = Object.fromEntries(taskPermissions(def, "us-east-1", "000000000000").map((x) => [x.service, x.statement]));
    expect(p.lambda).toEqual({ Effect: "Allow", Action: ["lambda:InvokeFunction"], Resource: [fn, `${fn}:*`] });
    expect(p.sqs.Resource).toEqual(["arn:aws:sqs:us-east-1:000000000000:jobs"]);
    expect(p.dynamodb).toMatchObject({ Action: ["dynamodb:PutItem"], Resource: ["arn:aws:dynamodb:us-east-1:000000000000:table/orders"] });
    expect(p.s3).toMatchObject({ Action: ["s3:ListBuckets"], Resource: ["*"] });
    expect(taskPermissions(JSON.stringify(TEMPLATES[0].definition()), "us-east-1", "000000000000")).toEqual([]);
  });
});

describe("config and aliases", () => {
  it("checks the Config settings", () => {
    const f = { ...defaultMachine(), name: "flow" };
    expect(configError(f, false)).toBeNull();
    expect(configError({ ...f, name: "" }, false)).toMatch(/name/);
    expect(configError({ ...f, name: "" }, true)).toBeNull();
    expect(configError({ ...f, roleMode: "existing" }, false)).toMatch(/execution role/);
    expect(configError({ ...f, logLevel: "ALL", logGroupMode: "existing" }, false)).toMatch(/log group/);
  });
  it("checks alias routing", () => {
    const v1 = "arn:aws:states:us-east-1:000000000000:stateMachine:m:1";
    const v2 = "arn:aws:states:us-east-1:000000000000:stateMachine:m:2";
    expect(aliasError({ name: "prod", description: "", routing: [{ versionArn: v1, weight: "100" }] }, false)).toBeNull();
    expect(aliasError({ name: "123", description: "", routing: [{ versionArn: v1, weight: "100" }] }, false)).toMatch(/only numbers/);
    expect(aliasError({ name: "p", description: "", routing: [{ versionArn: v1, weight: "60" }, { versionArn: v2, weight: "30" }] }, false)).toMatch(/add up to 100/);
    expect(aliasError({ name: "p", description: "", routing: [{ versionArn: v1, weight: "50" }, { versionArn: v1, weight: "50" }] }, false)).toMatch(/different/);
  });
});

describe("execution history", () => {
  const t = (ms: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, 0, ms)).toISOString();
  const events: HistoryEvent[] = [
    { id: 1, previousEventId: 0, type: "ExecutionStarted", timestamp: t(0), details: { input: "{}" } },
    { id: 2, previousEventId: 0, type: "PassStateEntered", timestamp: t(0), details: { name: "A", input: "{}" } },
    { id: 3, previousEventId: 2, type: "PassStateExited", timestamp: t(5), details: { name: "A", output: '{"x":1}' } },
    { id: 4, previousEventId: 3, type: "TaskStateEntered", timestamp: t(5), details: { name: "Call", input: '{"x":1}' } },
    { id: 5, previousEventId: 4, type: "TaskScheduled", timestamp: t(6), details: { resource: "invoke" } },
    { id: 6, previousEventId: 5, type: "TaskFailed", timestamp: t(250), details: { error: "Boom", cause: "bad" } },
    { id: 7, previousEventId: 6, type: "ExecutionFailed", timestamp: t(251), details: { error: "Boom" } },
  ];
  it("builds the Table view", () => {
    const rows = stateRows(events);
    expect(rows.map((r) => [r.name, r.type, r.status])).toEqual([
      ["A", "Pass", "Succeeded"],
      ["Call", "Task", "Failed"],
    ]);
    expect(rows[0]).toMatchObject({ startedAfterMs: 0, durationMs: 5, output: '{"x":1}' });
    expect(rows[1]).toMatchObject({ error: "Boom", cause: "bad", durationMs: 245 });
  });
  it("finds the step of task events", () => {
    expect(eventStep(events[5], events)).toBe("Call");
    expect(eventStep(events[0], events)).toBeUndefined();
  });
  it("formats durations", () => {
    expect(formatDuration(12)).toBe("12 ms");
    expect(formatDuration(1500)).toBe("1.500 s");
    expect(formatDuration(125_000)).toBe("2 min 5 s");
  });
});
