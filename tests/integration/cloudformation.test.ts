import { rmdirSync } from "node:fs";
import { SetQueueAttributesCommand } from "@aws-sdk/client-sqs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as cfn from "@/server/services/cloudformation";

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
    await new Promise((r) => setTimeout(r, 250));
    last = await fn();
  }
  return last;
}

const TEMPLATE_V1 = `AWSTemplateFormatVersion: '2010-09-09'
Description: Integration test stack
Parameters:
  EnvName:
    Type: String
    Default: dev
    AllowedValues: [dev, prod]
Resources:
  AppBucket:
    Type: AWS::S3::Bucket
    Properties:
      Tags:
        - Key: Env
          Value: !Ref EnvName
  JobsQueue:
    Type: AWS::SQS::Queue
    Properties:
      VisibilityTimeout: 45
  WorkerRole:
    Type: AWS::IAM::Role
    Properties:
      AssumeRolePolicyDocument:
        Version: '2012-10-17'
        Statement:
          - Effect: Allow
            Principal:
              Service: lambda.amazonaws.com
            Action: sts:AssumeRole
Outputs:
  BucketName:
    Value: !Ref AppBucket
    Export:
      Name: !Sub "\${AWS::StackName}-Bucket"
  QueueUrl:
    Value: !Ref JobsQueue
`;

describe("CloudFormation service against aws-emulator", () => {
  it("inspects template, creates stack, previews/executes change set, detects drift, manages policy & termination protection, and deletes cleanly", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Template summary
    const summary = await cfn.inspectTemplate(t, { templateBody: TEMPLATE_V1 });
    expect(summary.parameters).toEqual([
      expect.objectContaining({ key: "EnvName", defaultValue: "dev", allowedValues: ["dev", "prod"] }),
    ]);
    expect(summary.capabilities).toContain("CAPABILITY_IAM");
    expect(summary.resourceTypes).toContain("AWS::SQS::Queue");

    // 2. Create stack & inspect resources/events/template/exports
    const { stackId } = await cfn.createStack(t, {
      stackName: "it-cfn-stack",
      templateBody: TEMPLATE_V1,
      parameters: [{ key: "EnvName", value: "dev" }],
      capabilities: ["CAPABILITY_IAM"],
      onFailure: "ROLLBACK",
      terminationProtection: false,
      notificationArns: [],
      tags: [{ key: "Project", value: "Port9297" }],
    });
    expect(stackId).toContain("it-cfn-stack");

    const stack = await waitFor(
      () => cfn.getStack(t, stackId),
      (s) => s.status === "CREATE_COMPLETE",
    );
    expect(stack.status).toBe("CREATE_COMPLETE");
    expect(stack.outputs.some((o) => o.exportName === "it-cfn-stack-Bucket")).toBe(true);

    const resources = await cfn.listStackResources(t, stackId);
    expect(resources.find((r) => r.logicalId === "AppBucket")?.consoleHref).toMatch(/^\/s3\/buckets\//);
    expect(resources.find((r) => r.logicalId === "JobsQueue")?.consoleHref).toMatch(/^\/sqs\/queues\//);
    expect(resources.find((r) => r.logicalId === "WorkerRole")?.consoleHref).toMatch(/^\/iam\/roles\/details\//);

    const events = await cfn.listStackEvents(t, stackId);
    expect(events.length).toBeGreaterThan(0);

    const tplOrig = await cfn.getStackTemplate(t, stackId, "Original");
    expect(tplOrig.templateBody).toContain("AWS::SQS::Queue");

    const exportsList = await cfn.listExports(t);
    expect(exportsList).toContainEqual(
      expect.objectContaining({
        name: "it-cfn-stack-Bucket",
        exportingStackName: "it-cfn-stack",
        importingStacks: [],
      }),
    );

    // 3. Create & execute UPDATE Change Set
    const templateV2 = TEMPLATE_V1.replace("VisibilityTimeout: 45", "VisibilityTimeout: 90");
    const csCreated = await cfn.createChangeSet(t, {
      stackName: stackId,
      changeSetName: "update-timeout",
      changeSetType: "UPDATE",
      templateBody: templateV2,
      parameters: [{ key: "EnvName", value: "", usePreviousValue: true }],
      capabilities: ["CAPABILITY_IAM"],
      notificationArns: [],
      tags: [{ key: "Project", value: "Port9297" }],
    });

    const cs = await waitFor(
      () => cfn.getChangeSet(t, stackId, csCreated.id),
      (c) => c.status === "CREATE_COMPLETE",
    );
    expect(cs.executionStatus).toBe("AVAILABLE");
    expect(cs.changes).toContainEqual(
      expect.objectContaining({
        action: "Modify",
        logicalId: "JobsQueue",
        resourceType: "AWS::SQS::Queue",
      }),
    );

    await cfn.executeChangeSet(t, stackId, csCreated.id);
    const updated = await waitFor(
      () => cfn.getStack(t, stackId),
      (s) => s.status === "UPDATE_COMPLETE",
    );
    expect(updated.status).toBe("UPDATE_COMPLETE");

    // 4. Mutate SQS queue out-of-band & detect drift
    const queueUrl = updated.outputs.find((o) => o.key === "QueueUrl")!.value;
    const sqs = await getClient("sqs", port, "us-east-1");
    await sqs.send(new SetQueueAttributesCommand({ QueueUrl: queueUrl, Attributes: { VisibilityTimeout: "120" } }));

    const driftResult = await cfn.detectStackDrift(t, stackId);
    expect(driftResult.stackDriftStatus).toBe("DRIFTED");
    expect(driftResult.driftedResourceCount).toBeGreaterThanOrEqual(1);

    const resourceDrifts = await cfn.listResourceDrifts(t, stackId);
    const queueDrift = resourceDrifts.find((d) => d.logicalId === "JobsQueue");
    expect(queueDrift?.driftStatus).toBe("MODIFIED");
    expect(queueDrift?.propertyDifferences).toContainEqual(
      expect.objectContaining({ path: "/VisibilityTimeout", expected: "90", actual: "120" }),
    );

    // 5. Stack policy, termination protection, delete stack, and inspect deleted stack by StackId
    const policyJson = JSON.stringify({
      Statement: [{ Effect: "Allow", Action: "Update:*", Principal: "*", Resource: "*" }],
    });
    await cfn.setStackPolicy(t, stackId, policyJson);
    const savedPolicy = await cfn.getStackPolicy(t, stackId);
    expect(savedPolicy.policyBody).toContain("Update:*");

    await cfn.runStackAction(t, { id: stackId, action: "termination-protection", enabled: true });
    expect((await cfn.getStack(t, stackId)).terminationProtection).toBe(true);
    await cfn.runStackAction(t, { id: stackId, action: "termination-protection", enabled: false });

    await cfn.deleteStack(t, { id: stackId });
    const deletedStack = await waitFor(
      () => cfn.getStack(t, stackId),
      (s) => s.status === "DELETE_COMPLETE",
    );
    expect(deletedStack.status).toBe("DELETE_COMPLETE");

    const deletedList = await cfn.listStacks(t, "deleted");
    expect(deletedList.some((s) => s.id === stackId && s.status === "DELETE_COMPLETE")).toBe(true);

    // 6. Verify recorded calls & snippets
    const calls = listCalls({ port });
    const createCall = calls.find((c) => c.service === "cloudformation" && c.operation === "CreateStack" && c.ok);
    expect(createCall).toBeTruthy();
    expect(createCall!.snippets.cli).toContain("aws cloudformation create-stack");
    expect(createCall!.snippets.javascript).toContain("@aws-sdk/client-cloudformation");
    expect(createCall!.snippets.python).toContain('boto3.client("cloudformation")');
  }, 60_000);
});
