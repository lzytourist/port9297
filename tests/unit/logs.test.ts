import { describe, expect, it } from "vitest";
import {
  buildDataProtectionPolicy,
  buildInsightRule,
  bytesLabel,
  dataProtectionError,
  fieldIndexesError,
  filterNameError,
  fromTransformerConfig,
  groupHref,
  groupPageHref,
  isStatsQuery,
  metricFilterError,
  parseDataProtectionPolicy,
  rowsToCsv,
  savedQueryNameError,
  streamHref,
  toTransformerConfig,
  transformerError,
  type InsightRuleForm,
} from "@/lib/logs";

const filter = { name: "errors", pattern: "ERROR", namespace: "MyApp", metricName: "ErrorCount", metricValue: "1", dimensions: [] as { key: string; value: string }[] };

describe("links", () => {
  it("keeps slashes in names inside the query string", () => {
    expect(groupHref("/aws/lambda/fn")).toBe("/logs/groups/details?name=%2Faws%2Flambda%2Ffn");
    expect(streamHref("/aws/lambda/fn", "2026/01/01/[$LATEST]abc")).toBe("/logs/groups/stream?group=%2Faws%2Flambda%2Ffn&stream=2026%2F01%2F01%2F%5B%24LATEST%5Dabc");
    expect(groupPageHref("subscription-filter", "app", { type: "kinesis" })).toBe("/logs/groups/subscription-filter?name=app&type=kinesis");
  });
});

describe("metric filters", () => {
  it("accepts a counting filter and a field value", () => {
    expect(metricFilterError(filter)).toBeNull();
    expect(metricFilterError({ ...filter, metricValue: "$.latency" })).toBeNull();
  });
  it("rejects bad names, values and dimension rules", () => {
    expect(filterNameError("a:b")).toMatch(/can't contain/);
    expect(metricFilterError({ ...filter, namespace: "" })).toMatch(/namespace/);
    expect(metricFilterError({ ...filter, metricValue: "abc" })).toMatch(/number or a field/);
    expect(metricFilterError({ ...filter, dimensions: [{ key: "a", value: "$.a" }], defaultValue: 0 })).toMatch(/default value/);
    expect(metricFilterError({ ...filter, dimensions: [{ key: "a", value: "a" }] })).toMatch(/from a field/);
    const four = Array.from({ length: 4 }, (_, i) => ({ key: `k${i}`, value: `$.k${i}` }));
    expect(metricFilterError({ ...filter, dimensions: four })).toMatch(/three/);
  });
});

describe("data protection policies", () => {
  const form = { identifiers: ["EmailAddress"], custom: [{ name: "EmployeeId", regex: "EMP-\\d{6}" }], auditLogGroup: "audit", auditBucket: "" };
  it("round-trips through the policy document", () => {
    const doc = buildDataProtectionPolicy(form);
    const p = JSON.parse(doc);
    expect(p.Statement.map((s: { Operation: Record<string, unknown> }) => Object.keys(s.Operation)[0])).toEqual(["Audit", "Deidentify"]);
    expect(p.Statement[0].DataIdentifier).toEqual(["arn:aws:dataprotection::aws:data-identifier/EmailAddress", "EmployeeId"]);
    expect(parseDataProtectionPolicy(doc)).toEqual(form);
  });
  it("validates identifiers", () => {
    expect(dataProtectionError({ ...form, identifiers: [], custom: [] })).toMatch(/at least one/);
    expect(dataProtectionError({ ...form, custom: [{ name: "x", regex: "(" }] })).toMatch(/isn't valid/);
    expect(dataProtectionError({ ...form, custom: [form.custom[0], form.custom[0]] })).toMatch(/more than once/);
    expect(parseDataProtectionPolicy("not json").identifiers).toEqual([]);
  });
});

describe("field indexes and transformers", () => {
  it("checks field index lists", () => {
    expect(fieldIndexesError(["requestId", "level"])).toBeNull();
    expect(fieldIndexesError(["a", "a"])).toMatch(/more than once/);
    expect(fieldIndexesError([""])).toMatch(/empty/);
    expect(fieldIndexesError(Array.from({ length: 21 }, (_, i) => `f${i}`))).toMatch(/20/);
  });
  it("checks transformer rules and converts the config", () => {
    const steps = [
      { type: "parseJSON", params: "{}" },
      { type: "addKeys", params: '{"entries":[{"key":"env","value":"dev"}]}' },
    ];
    expect(transformerError(steps)).toBeNull();
    expect(transformerError([steps[1]])).toMatch(/parser/);
    expect(transformerError([steps[0], { type: "grok", params: "{}" }, { type: "grok", params: "{}" }])).toMatch(/grok/);
    expect(transformerError([steps[0], { type: "addKeys", params: "{" }])).toMatch(/valid JSON/);
    const config = toTransformerConfig(steps);
    expect(config).toEqual([{ parseJSON: {} }, { addKeys: { entries: [{ key: "env", value: "dev" }] } }]);
    expect(toTransformerConfig(fromTransformerConfig(config))).toEqual(config);
  });
});

describe("Contributor Insights rules", () => {
  it("builds a log-group rule definition", () => {
    const f: InsightRuleForm = { name: "top-ips", format: "JSON", keys: ["$.ip"], aggregateOn: "Count", valueOf: "", filters: [{ match: "$.status", operator: "In", value: "500, 503" }] };
    const rule = JSON.parse(buildInsightRule(f, ["app"]));
    expect(rule.Schema).toEqual({ Name: "CloudWatchLogRule", Version: 1 });
    expect(rule.LogGroupNames).toEqual(["app"]);
    expect(rule.Contribution).toEqual({ Keys: ["$.ip"], Filters: [{ Match: "$.status", In: ["500", "503"] }] });
    expect(rule.AggregateOn).toBe("Count");
  });
});

describe("Logs Insights helpers", () => {
  it("validates saved query names with folders", () => {
    expect(savedQueryNameError("ops/errors")).toBeNull();
    expect(savedQueryNameError("ops//errors")).toMatch(/empty/);
    expect(savedQueryNameError("")).toMatch(/Enter/);
  });
  it("recognizes stats queries", () => {
    expect(isStatsQuery("fields @message | stats count(*) by bin(5m)")).toBe(true);
    expect(isStatsQuery("stats count(*)")).toBe(true);
    expect(isStatsQuery("fields @message | sort @timestamp desc")).toBe(false);
  });
  it("writes CSV with quoting and every column", () => {
    expect(rowsToCsv([{ a: "1", b: 'say "hi", ok' }, { a: "2", c: "x" }])).toBe('a,b,c\n1,"say ""hi"", ok",\n2,,x\n');
  });
  it("formats stored bytes", () => {
    expect(bytesLabel(undefined)).toBe("-");
    expect(bytesLabel(512)).toBe("512 B");
    expect(bytesLabel(2048)).toMatch(/^2(\.0)? KB$/);
  });
});
