import { describe, expect, it } from "vitest";
import {
  buildScheduleExpression,
  consoleHrefForTargetArn,
  formatAtTimestamp,
  isPipeTransitioning,
  parseScheduleExpressionKind,
  pipeFormError,
  pipeStateIndicator,
  scheduleFormError,
  scheduleGroupFormError,
  schedulerStateIndicator,
  serviceLabelForArn,
  shortNameForArn,
  STARTER_PIPE_FILTERS,
} from "@/lib/scheduler-pipes";

describe("EventBridge Scheduler expression helpers & indicators", () => {
  it("formats at(), singular/plural rate(), and cron() schedule expressions", () => {
    expect(formatAtTimestamp(new Date("2026-12-29T12:34:56.789Z"))).toBe("2026-12-29T12:34:56");
    expect(buildScheduleExpression({ kind: "at", atIso: "2026-12-29T12:34:56Z" })).toBe("at(2026-12-29T12:34:56)");
    expect(buildScheduleExpression({ kind: "rate", rateValue: "1", rateUnit: "minutes" })).toBe("rate(1 minute)");
    expect(buildScheduleExpression({ kind: "rate", rateValue: "5", rateUnit: "minutes" })).toBe("rate(5 minutes)");
    expect(buildScheduleExpression({ kind: "rate", rateValue: "1", rateUnit: "hours" })).toBe("rate(1 hour)");
    expect(buildScheduleExpression({ kind: "cron", cronExpr: "0 12 * * ? *" })).toBe("cron(0 12 * * ? *)");
    expect(buildScheduleExpression({ kind: "cron", cronExpr: "cron(0 12 * * ? *)" })).toBe("cron(0 12 * * ? *)");
  });

  it("classifies schedule expressions and state badges", () => {
    expect(parseScheduleExpressionKind("at(2026-12-29T12:00:00)")).toBe("One-time");
    expect(parseScheduleExpressionKind("rate(5 minutes)")).toBe("Rate-based");
    expect(parseScheduleExpressionKind("cron(0 12 * * ? *)")).toBe("Cron-based");
    expect(schedulerStateIndicator("ENABLED").type).toBe("success");
    expect(schedulerStateIndicator("DISABLED").type).toBe("stopped");

    expect(isPipeTransitioning("CREATING")).toBe(true);
    expect(isPipeTransitioning("STOPPING")).toBe(true);
    expect(isPipeTransitioning("RUNNING")).toBe(false);
    expect(pipeStateIndicator("RUNNING").type).toBe("success");
    expect(pipeStateIndicator("STOPPED").type).toBe("stopped");
    expect(pipeStateIndicator("CREATING").type).toBe("in-progress");
  });
});

describe("ARN cross-console linking & validators", () => {
  it("maps target and source ARNs to Port9297 console URLs and labels", () => {
    expect(serviceLabelForArn("arn:aws:sqs:us-east-1:000000000000:jobs")).toBe("SQS");
    expect(shortNameForArn("arn:aws:sqs:us-east-1:000000000000:jobs")).toBe("jobs");
    expect(consoleHrefForTargetArn("arn:aws:sqs:us-east-1:000000000000:jobs")).toBe("/sqs/queues/jobs");
    expect(consoleHrefForTargetArn("arn:aws:sns:us-east-1:000000000000:alerts")).toBe("/sns/topics/alerts");
    expect(consoleHrefForTargetArn("arn:aws:lambda:us-east-1:000000000000:function:enrich-fn")).toBe(
      "/lambda/functions/enrich-fn",
    );
    expect(consoleHrefForTargetArn("arn:aws:states:us-east-1:000000000000:stateMachine:sm1")).toContain(
      "/stepfunctions/state-machine?arn=",
    );
    expect(consoleHrefForTargetArn("arn:aws:events:us-east-1:000000000000:event-bus/default")).toBe(
      "/events/bus?name=default",
    );
    expect(consoleHrefForTargetArn("arn:aws:kinesis:us-east-1:000000000000:stream/orders")).toBe(
      "/kinesis/streams/stream?name=orders",
    );
    expect(consoleHrefForTargetArn("arn:aws:firehose:us-east-1:000000000000:deliverystream/logs")).toBe(
      "/firehose/stream?name=logs",
    );
    expect(consoleHrefForTargetArn("arn:aws:dynamodb:us-east-1:000000000000:table/Orders/stream/2026")).toBe(
      "/dynamodb/tables/Orders",
    );
  });

  it("validates schedule groups, schedules, pipes, and starter filters", () => {
    expect(scheduleGroupFormError("ops-group")).toBeNull();
    expect(scheduleGroupFormError("bad group!")).toMatch(/1–64/);

    expect(
      scheduleFormError({
        name: "s1",
        scheduleExpression: "rate(5 minutes)",
        targetArn: "arn:aws:sqs:us-east-1:000000000000:q1",
        flexibleWindowMode: "OFF",
        targetInput: '{"ok":true}',
      }),
    ).toBeNull();
    expect(
      scheduleFormError({
        name: "s1",
        scheduleExpression: "invalid",
        targetArn: "arn:aws:sqs:us-east-1:000000000000:q1",
        flexibleWindowMode: "OFF",
      }),
    ).toMatch(/at\(\.\.\.\)/);
    expect(
      scheduleFormError({
        name: "s1",
        scheduleExpression: "rate(5 minutes)",
        targetArn: "arn:aws:sqs:us-east-1:000000000000:q1",
        flexibleWindowMode: "OFF",
        targetInput: "{bad json",
      }),
    ).toMatch(/valid JSON/);

    expect(
      pipeFormError({
        name: "p1",
        sourceArn: "arn:aws:sqs:us-east-1:000000000000:src",
        targetArn: "arn:aws:sqs:us-east-1:000000000000:dst",
        filterPatterns: ['{"eventSource":["aws:sqs"]}'],
      }),
    ).toBeNull();
    expect(
      pipeFormError({
        name: "p1",
        sourceArn: "arn:aws:sqs:us-east-1:000000000000:src",
        targetArn: "arn:aws:sqs:us-east-1:000000000000:dst",
        filterPatterns: ["not-json"],
      }),
    ).toMatch(/valid JSON/);

    for (const f of STARTER_PIPE_FILTERS) {
      expect(() => JSON.parse(f.pattern)).not.toThrow();
    }
  });
});
