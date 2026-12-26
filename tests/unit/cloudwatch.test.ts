import { describe, expect, it } from "vitest";
import {
  actionLists,
  actionsError,
  actionsOf,
  alarmPeriodError,
  autoPeriod,
  buildLogWidgetQuery,
  compositeRuleError,
  conditionText,
  cronError,
  dashboardBodyJson,
  dashboardNameError,
  defaultMetricAlarmForm,
  emptyGraph,
  formatRelative,
  graphError,
  metricStepError,
  muteDuration,
  nextId,
  nextSlot,
  parseBand,
  parseDashboardBody,
  parseInline,
  parseLogWidgetQuery,
  parseMarkdown,
  parseMuteDuration,
  parseRelative,
  resolveRange,
  rowsFromWidgetMetrics,
  rowsToWidgetMetrics,
  ruleAlarms,
  settleLayout,
  type GraphRow,
  type MetricAlarmForm,
  type Widget,
} from "@/lib/cloudwatch";

const m1: GraphRow = { kind: "metric", id: "m1", namespace: "Lab", metricName: "Hits", dimensions: [{ name: "Page", value: "home" }], stat: "Sum", period: 60, label: "", visible: true, yAxis: "left" };

describe("graphs", () => {
  it("checks ids, statistics and expressions", () => {
    expect(graphError({ ...emptyGraph(), rows: [m1] })).toBeNull();
    expect(graphError({ ...emptyGraph(), rows: [{ ...m1, id: "M1" }] })).toMatch(/lowercase/);
    expect(graphError({ ...emptyGraph(), rows: [m1, { ...m1 }] })).toMatch(/more than once/);
    expect(graphError({ ...emptyGraph(), rows: [{ ...m1, stat: "Median" }] })).toMatch(/isn't a statistic/);
    expect(graphError({ ...emptyGraph(), rows: [{ ...m1, stat: "p99.9" }] })).toBeNull();
    expect(graphError({ ...emptyGraph(), rows: [{ kind: "expression", id: "e1", expression: " ", label: "", visible: true, yAxis: "left" }] })).toMatch(/enter an expression/);
  });

  it("picks the next free id", () => {
    expect(nextId([m1], "m")).toBe("m2");
    expect(nextId([], "e")).toBe("e1");
    expect(nextId([m1, { ...m1, id: "m2" }], "m")).toBe("m3");
  });

  it("reads anomaly detection bands", () => {
    expect(parseBand("ANOMALY_DETECTION_BAND(m1, 3)")).toEqual({ metricId: "m1", width: 3 });
    expect(parseBand("ANOMALY_DETECTION_BAND(m2)")).toEqual({ metricId: "m2", width: 2 });
    expect(parseBand("m1 * 2")).toBeNull();
  });

  it("round-trips widget metrics, including '.' repeats and expressions", () => {
    const rows = rowsFromWidgetMetrics(
      [
        ["Lab", "Hits", "Page", "home", { stat: "Sum" }],
        [".", ".", ".", "about", { yAxis: "right", label: "About" }],
        [{ expression: "m1 + m2", id: "e1", label: "Total" }],
      ],
      { stat: "Average", period: 300 },
    );
    expect(rows).toHaveLength(3);
    expect(rows[1]).toMatchObject({ kind: "metric", namespace: "Lab", metricName: "Hits", dimensions: [{ name: "Page", value: "about" }], stat: "Average", period: 300, yAxis: "right", label: "About" });
    expect(rows[2]).toMatchObject({ kind: "expression", id: "e1", expression: "m1 + m2" });
    const again = rowsFromWidgetMetrics(rowsToWidgetMetrics(rows), { stat: "Average", period: 300 });
    expect(again).toEqual(rows.map((r) => ({ ...r, color: undefined })));
  });
});

describe("time ranges", () => {
  it("parses and formats ISO 8601 relative ranges", () => {
    expect(parseRelative("-PT3H")).toBe(180);
    expect(parseRelative("-P1D")).toBe(1440);
    expect(parseRelative("-P1W")).toBe(10080);
    expect(parseRelative("-PT15M")).toBe(15);
    expect(parseRelative("-P")).toBeNull();
    expect(parseRelative("2026-01-01T00:00:00Z")).toBeNull();
    expect(formatRelative(180)).toBe("-PT3H");
    expect(formatRelative(1440)).toBe("-P1D");
    expect(formatRelative(10080)).toBe("-P1W");
    expect(formatRelative(90)).toBe("-PT90M");
  });

  it("resolves ranges and picks an automatic period", () => {
    const now = Date.UTC(2026, 0, 2);
    const r = resolveRange({ type: "relative", minutes: 60 }, now);
    expect(r.end.getTime() - r.start.getTime()).toBe(3_600_000);
    expect(autoPeriod({ type: "relative", minutes: 180 })).toBe(60);
    expect(autoPeriod({ type: "relative", minutes: 1440 })).toBe(300);
    expect(autoPeriod({ type: "relative", minutes: 4320 })).toBe(900);
    expect(autoPeriod({ type: "relative", minutes: 10080 })).toBe(3600);
  });
});

describe("dashboards", () => {
  it("parses a body and keeps widgets and fields it doesn't know", () => {
    const body = parseDashboardBody(
      JSON.stringify({
        start: "-PT6H",
        periodOverride: "inherit",
        variables: [{ id: "v" }],
        widgets: [
          { type: "metric", x: 0, y: 0, width: 12, height: 6, properties: { title: "Hits", view: "timeSeries", stacked: true, region: "us-east-1", metrics: [["Lab", "Hits"]] } },
          { type: "text", x: 12, y: 0, width: 6, height: 3, properties: { markdown: "# Hi", background: "transparent" } },
          { type: "explorer", x: 0, y: 6, width: 24, height: 8, properties: { foo: 1 } },
        ],
      }),
    );
    expect(body.start).toBe("-PT6H");
    expect(body.periodOverride).toBe("inherit");
    expect(body.extra).toEqual({ variables: [{ id: "v" }] });
    expect(body.widgets.map((w) => w.type)).toEqual(["metric", "text", "other"]);
    const metric = body.widgets[0] as Extract<Widget, { type: "metric" }>;
    expect(metric.graph.view).toBe("stacked");
    const json = JSON.parse(dashboardBodyJson(body));
    expect(json.variables).toEqual([{ id: "v" }]);
    expect(json.widgets[2]).toEqual({ type: "explorer", x: 0, y: 6, width: 24, height: 8, properties: { foo: 1 } });
    expect(json.widgets[1].properties).toEqual({ markdown: "# Hi", background: "transparent" });
    expect(json.widgets[0].properties.stacked).toBe(true);
  });

  it("treats a broken body as empty", () => {
    expect(parseDashboardBody("not json").widgets).toEqual([]);
  });

  it("pushes overlapped widgets down and keeps them in the grid", () => {
    const t = (x: number, y: number, width: number, height: number): Widget => ({ type: "text", x, y, width, height, markdown: "", background: "solid" });
    const out = settleLayout([t(0, 0, 12, 4), t(0, 4, 12, 4), t(30, 0, 30, 2)], 0);
    expect(out[0]).toMatchObject({ x: 0, y: 0 });
    expect(out[2]).toMatchObject({ x: 0, width: 24 });
    // The widget that moved keeps its place; the others don't overlap it or each other.
    const moved = settleLayout([t(0, 0, 12, 4), t(6, 2, 12, 4)], 1);
    expect(moved[1]).toMatchObject({ x: 6, y: 2 });
    expect(moved[0].y).toBeGreaterThanOrEqual(6);
  });

  it("places new widgets beside the last row, or below it", () => {
    const t = (x: number, y: number, width: number, height: number): Widget => ({ type: "text", x, y, width, height, markdown: "", background: "solid" });
    expect(nextSlot([], 6, 6)).toEqual({ x: 0, y: 0, width: 6, height: 6 });
    expect(nextSlot([t(0, 0, 6, 6)], 6, 6)).toEqual({ x: 6, y: 0, width: 6, height: 6 });
    expect(nextSlot([t(0, 0, 20, 6)], 6, 6)).toEqual({ x: 0, y: 6, width: 6, height: 6 });
  });

  it("checks dashboard names", () => {
    expect(dashboardNameError("Prod-API_1")).toBeNull();
    expect(dashboardNameError("")).toMatch(/Enter/);
    expect(dashboardNameError("has space")).toMatch(/alphanumerics/);
  });

  it("splits and builds log widget queries", () => {
    expect(parseLogWidgetQuery("SOURCE '/a' | SOURCE '/b' | fields @message | limit 5")).toEqual({ groups: ["/a", "/b"], query: "fields @message | limit 5" });
    expect(buildLogWidgetQuery(["/a"], "stats count(*)")).toBe("SOURCE '/a' | stats count(*)");
    expect(parseLogWidgetQuery(buildLogWidgetQuery(["/it's"], "fields x")).groups).toEqual(["/it's"]);
  });
});

describe("markdown", () => {
  it("parses headings, lists, code and rules", () => {
    const blocks = parseMarkdown("# Title\n\nSome **bold** text\nsame paragraph\n\n- a\n- b\n\n1. one\n\n---\n```\ncode\n```");
    expect(blocks.map((b) => b.kind)).toEqual(["heading", "paragraph", "list", "list", "rule", "code"]);
    expect(blocks[2]).toMatchObject({ ordered: false });
    expect((blocks[2] as { items: unknown[] }).items).toHaveLength(2);
    expect(blocks[3]).toMatchObject({ ordered: true });
  });

  it("only keeps safe links", () => {
    expect(parseInline("[a](https://x.example) [b](javascript:alert(1))")).toEqual([
      { kind: "link", text: "a", href: "https://x.example" },
      { kind: "text", text: " " },
      { kind: "text", text: "b" },
      { kind: "text", text: ")" },
    ]);
  });
});

describe("alarm actions", () => {
  it("splits ARNs into kinds and back", () => {
    const actions = actionsOf({ ALARM: ["arn:aws:sns:us-east-1:000000000000:t", "arn:aws:automate:us-east-1:ec2:stop"], OK: ["arn:aws:lambda:us-east-1:000000000000:function:f"], INSUFFICIENT_DATA: [] });
    expect(actions).toEqual([
      { state: "ALARM", kind: "sns", target: "arn:aws:sns:us-east-1:000000000000:t" },
      { state: "ALARM", kind: "ec2", target: "stop" },
      { state: "OK", kind: "lambda", target: "arn:aws:lambda:us-east-1:000000000000:function:f" },
    ]);
    expect(actionLists(actions, "us-east-1")).toEqual({ ALARM: ["arn:aws:sns:us-east-1:000000000000:t", "arn:aws:automate:us-east-1:ec2:stop"], OK: ["arn:aws:lambda:us-east-1:000000000000:function:f"], INSUFFICIENT_DATA: [] });
  });

  it("requires targets and limits actions per state", () => {
    expect(actionsError([{ state: "ALARM", kind: "sns", target: "" }])).toMatch(/Choose an SNS topic/);
    expect(actionsError([{ state: "ALARM", kind: "sns", target: "nope" }])).toMatch(/isn't an SNS topic ARN/);
    const six = Array.from({ length: 6 }, (_, i) => ({ state: "OK" as const, kind: "sns" as const, target: `arn:aws:sns:us-east-1:000000000000:t${i}` }));
    expect(actionsError(six)).toMatch(/up to 5 actions/);
  });
});

describe("metric alarms", () => {
  const form = (patch: Partial<MetricAlarmForm>): MetricAlarmForm => ({ ...defaultMetricAlarmForm(), rows: [m1], returnId: "m1", threshold: 5, ...patch });

  it("checks the metric and conditions step", () => {
    expect(metricStepError(form({}))).toBeNull();
    expect(metricStepError(form({ rows: [], returnId: "" }))).toMatch(/Select a metric/);
    expect(metricStepError(form({ threshold: NaN }))).toMatch(/threshold/);
    expect(metricStepError(form({ datapointsToAlarm: 3, evaluationPeriods: 2 }))).toMatch(/Datapoints to alarm/);
    expect(metricStepError(form({ rows: [{ ...m1, period: 45 }] }))).toMatch(/10, 20, 30 or a multiple of 60/);
    expect(metricStepError(form({ thresholdType: "anomaly", bandWidth: 0 }))).toMatch(/greater than 0/);
    const search: GraphRow = { kind: "expression", id: "e1", expression: "SEARCH('{Lab} Hits', 'Sum')", label: "", visible: true, yAxis: "left" };
    expect(metricStepError(form({ rows: [m1, search], returnId: "e1" }))).toMatch(/SEARCH/);
  });

  it("knows the periods alarms accept", () => {
    expect(alarmPeriodError(10)).toBeNull();
    expect(alarmPeriodError(120)).toBeNull();
    expect(alarmPeriodError(90)).not.toBeNull();
  });

  it("describes conditions like the console", () => {
    expect(conditionText({ subject: "Hits", comparison: "GreaterThanThreshold", threshold: 5, evaluationPeriods: 3, datapointsToAlarm: 2, periodSeconds: 60 })).toBe("Hits > 5 for 2 datapoints within 3 minutes");
  });
});

describe("composite alarm rules", () => {
  it("accepts valid rules and names the alarms in them", () => {
    expect(compositeRuleError('ALARM("a") AND (OK("b") OR NOT INSUFFICIENT_DATA("c"))')).toBeNull();
    expect(compositeRuleError("TRUE")).toBeNull();
    expect(ruleAlarms('ALARM("a") OR ALARM(arn:aws:cloudwatch:us-east-1:000000000000:alarm:b)')).toEqual(["a", "b"]);
  });

  it("finds mistakes", () => {
    expect(compositeRuleError("")).toMatch(/Enter/);
    expect(compositeRuleError('ALARM("a") AND')).toMatch(/ends with an operator/);
    expect(compositeRuleError('ALARM("a") ALARM("b")')).toMatch(/AND or OR between/);
    expect(compositeRuleError('(ALARM("a")')).toMatch(/parentheses/);
    expect(compositeRuleError('ALARM("a") XOR ALARM("b")')).toMatch(/isn't valid/);
    expect(compositeRuleError('ALARM("ghost")', ["a"])).toMatch(/no alarm named "ghost"/);
  });
});

describe("mute rules", () => {
  it("converts durations", () => {
    expect(muteDuration(2, "hours")).toBe("PT2H");
    expect(muteDuration(90, "minutes")).toBe("PT90M");
    expect(muteDuration(3, "days")).toBe("P3D");
    expect(parseMuteDuration("PT2H")).toEqual({ value: 2, unit: "hours" });
    expect(parseMuteDuration("P1DT12H")).toEqual({ value: 36, unit: "hours" });
    expect(parseMuteDuration("PT45M")).toEqual({ value: 45, unit: "minutes" });
  });

  it("checks five-field cron expressions", () => {
    expect(cronError("0 2 * * *")).toBeNull();
    expect(cronError("0 22 * * FRI")).toBeNull();
    expect(cronError("0 22 * * ? *")).toMatch(/five fields/);
    expect(cronError("0 2 * * ?")).toMatch(/Each field/);
  });
});
