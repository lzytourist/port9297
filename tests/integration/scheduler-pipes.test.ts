import { rmdirSync } from "node:fs";
import { CreateRoleCommand, PutRolePolicyCommand } from "@aws-sdk/client-iam";
import { CreateFunctionCommand, DeleteFunctionCommand } from "@aws-sdk/client-lambda";
import {
  CreateQueueCommand,
  DeleteQueueCommand,
  GetQueueAttributesCommand,
  ReceiveMessageCommand,
  SendMessageCommand,
} from "@aws-sdk/client-sqs";
import { strToU8, zipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { formatAtTimestamp } from "@/lib/scheduler-pipes";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as sp from "@/server/services/scheduler-pipes";

let port = 0;

beforeAll(async () => {
  ({ port } = await startEmulator(0));
});

afterAll(async () => {
  if (!port) return;
  await stopEmulator(port).catch(() => {});
  try {
    rmdirSync(instanceDir(port));
  } catch {
    // leave if non-empty
  }
});

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 15_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 300));
    last = await fn();
  }
  return last;
}

describe("EventBridge Scheduler & EventBridge Pipes against aws-emulator", () => {
  it("fires a live one-time at() schedule into SQS, manages schedule groups/tags, and runs a live SQS -> Lambda Enrichment -> SQS Pipe", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    const sqs = await getClient("sqs", port, t.region);
    const iam = await getClient("iam", port, t.region);
    const lambda = await getClient("lambda", port, t.region);

    // Create SQS queues for Scheduler target, Pipe source, and Pipe target
    const [schedQ, pipeSrcQ, pipeDstQ] = await Promise.all([
      sqs.send(new CreateQueueCommand({ QueueName: "it-sched-dst" })),
      sqs.send(new CreateQueueCommand({ QueueName: "it-pipe-src" })),
      sqs.send(new CreateQueueCommand({ QueueName: "it-pipe-dst" })),
    ]);
    const arnOf = async (url: string) =>
      (await sqs.send(new GetQueueAttributesCommand({ QueueUrl: url, AttributeNames: ["QueueArn"] }))).Attributes!
        .QueueArn!;
    const [schedArn, pipeSrcArn, pipeDstArn] = await Promise.all([
      arnOf(schedQ.QueueUrl!),
      arnOf(pipeSrcQ.QueueUrl!),
      arnOf(pipeDstQ.QueueUrl!),
    ]);

    // 1. Schedule Group CRUD + Tags
    const group = await sp.createScheduleGroup(t, {
      name: "it-ops-group",
      tags: [{ key: "Team", value: "Platform" }],
    });
    expect(group.name).toBe("it-ops-group");
    expect(group.tags).toContainEqual({ key: "Team", value: "Platform" });

    const updatedGroupTags = await sp.updateScheduleGroupTags(t, group.arn, [
      { key: "Team", value: "Core" },
      { key: "Env", value: "Test" },
    ]);
    expect(updatedGroupTags).toContainEqual({ key: "Env", value: "Test" });

    // 2. Live one-shot at(+2s) Schedule firing into SQS (auto-creates Port9297EventBridgeExecRole)
    const fireAt = formatAtTimestamp(new Date(Date.now() + 2_000));
    const sched = await sp.createSchedule(t, {
      name: "it-one-shot",
      groupName: "it-ops-group",
      scheduleExpression: `at(${fireAt})`,
      scheduleExpressionTimezone: "UTC",
      flexibleWindowMode: "OFF",
      actionAfterCompletion: "NONE",
      targetArn: schedArn,
      targetInput: JSON.stringify({ hello: "from-scheduler-it" }),
    });
    expect(sched.name).toBe("it-one-shot");
    expect(await sp.countSchedules(t)).toBeGreaterThanOrEqual(1);

    const schedDeliveries = await waitFor(
      async () =>
        (await sqs.send(new ReceiveMessageCommand({ QueueUrl: schedQ.QueueUrl!, MaxNumberOfMessages: 5 }))).Messages ??
        [],
      (msgs) => msgs.length > 0,
      15_000,
    );
    expect(schedDeliveries.some((m) => m.Body?.includes("from-scheduler-it"))).toBe(true);

    // Toggle schedule state & clean up schedule + group
    const disabled = await sp.setScheduleEnabled(t, "it-one-shot", "it-ops-group", false);
    expect(disabled.state).toBe("DISABLED");
    await sp.deleteSchedule(t, "it-one-shot", "it-ops-group");
    await sp.deleteScheduleGroup(t, "it-ops-group");

    // 3. Live EventBridge Pipe: SQS -> Node.js 22 Lambda Enrichment -> SQS
    const fnRole = await iam.send(
      new CreateRoleCommand({
        RoleName: "it-pipe-lambda-role",
        AssumeRolePolicyDocument: JSON.stringify({
          Version: "2012-10-17",
          Statement: [{ Effect: "Allow", Principal: { Service: "lambda.amazonaws.com" }, Action: "sts:AssumeRole" }],
        }),
      }),
    );
    await iam.send(
      new PutRolePolicyCommand({
        RoleName: "it-pipe-lambda-role",
        PolicyName: "logs",
        PolicyDocument: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Action: "*", Resource: "*" }] }),
      }),
    );
    const zip = zipSync({
      "index.js": strToU8(
        `exports.handler = async (records) => records.map((r) => ({ originalBody: r.body, enriched: true }));`,
      ),
    });
    const fn = await lambda.send(
      new CreateFunctionCommand({
        FunctionName: "it-pipe-enricher",
        Runtime: "nodejs22.x",
        Handler: "index.handler",
        Role: fnRole.Role!.Arn!,
        Code: { ZipFile: zip },
      }),
    );
    await new Promise((r) => setTimeout(r, 800));

    const createdPipe = await sp.createPipe(t, {
      name: "it-enriched-pipe",
      description: "Live SQS to SQS pipe with Lambda enrichment",
      desiredState: "RUNNING",
      sourceArn: pipeSrcArn,
      batchSize: 1,
      enrichmentArn: fn.FunctionArn!,
      targetArn: pipeDstArn,
      tags: [{ key: "Flow", value: "Orders" }],
    });
    expect(createdPipe.name).toBe("it-enriched-pipe");
    expect(createdPipe.tags).toContainEqual({ key: "Flow", value: "Orders" });

    const runningPipe = await waitFor(
      () => sp.getPipe(t, "it-enriched-pipe"),
      (p) => p.currentState === "RUNNING",
    );
    expect(runningPipe.currentState).toBe("RUNNING");
    expect(await sp.countPipes(t)).toBeGreaterThanOrEqual(1);

    await sqs.send(new SendMessageCommand({ QueueUrl: pipeSrcQ.QueueUrl!, MessageBody: JSON.stringify({ orderId: 77 }) }));

    const pipeDeliveries = await waitFor(
      async () =>
        (await sqs.send(new ReceiveMessageCommand({ QueueUrl: pipeDstQ.QueueUrl!, MaxNumberOfMessages: 5 }))).Messages ??
        [],
      (msgs) => msgs.length > 0,
      15_000,
    );
    expect(pipeDeliveries.some((m) => m.Body?.includes('"enriched":true') && m.Body?.includes("77"))).toBe(true);

    // Pipe tags update, StopPipe, and Teardown
    const nextPipeTags = await sp.updatePipeTags(t, runningPipe.arn, [{ key: "Env", value: "Stage" }]);
    expect(nextPipeTags).toEqual([{ key: "Env", value: "Stage" }]);

    await sp.stopPipe(t, "it-enriched-pipe");
    const stoppedPipe = await waitFor(
      () => sp.getPipe(t, "it-enriched-pipe"),
      (p) => p.currentState === "STOPPED",
    );
    expect(stoppedPipe.currentState).toBe("STOPPED");

    await sp.deletePipe(t, "it-enriched-pipe");
    await lambda.send(new DeleteFunctionCommand({ FunctionName: "it-pipe-enricher" }));
    await Promise.all([
      sqs.send(new DeleteQueueCommand({ QueueUrl: schedQ.QueueUrl! })),
      sqs.send(new DeleteQueueCommand({ QueueUrl: pipeSrcQ.QueueUrl! })),
      sqs.send(new DeleteQueueCommand({ QueueUrl: pipeDstQ.QueueUrl! })),
    ]);

    // Verify CLI snippets recorded for both scheduler and pipes
    const calls = listCalls({ port });
    expect(calls.some((c) => c.service === "scheduler" && c.snippets.cli.startsWith("aws scheduler "))).toBe(true);
    expect(calls.some((c) => c.service === "pipes" && c.snippets.cli.startsWith("aws pipes "))).toBe(true);
  }, 60_000);
});
