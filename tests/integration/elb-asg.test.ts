import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as asg from "@/server/services/autoscaling";
import * as ec2 from "@/server/services/ec2";
import * as elb from "@/server/services/elb";
import * as lambda from "@/server/services/lambda";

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

async function waitFor<T>(fn: () => Promise<T>, ready: (v: T) => boolean, timeoutMs = 20_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let last = await fn();
  while (!ready(last) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
    last = await fn();
  }
  return last;
}

describe("ELB (ALB) and EC2 Auto Scaling against aws-emulator", () => {
  it("runs Launch Templates, live ALB HTTP routing (fixed-response + Lambda target), Auto Scaling Group scaling + target registration, and clean teardown", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Discover default VPC & two subnets in distinct AZs
    const [vpcs, subnets] = await Promise.all([ec2.listVpcs(t), ec2.listSubnets(t)]);
    const vpc = vpcs.find((v) => v.isDefault) ?? vpcs[0];
    expect(vpc).toBeTruthy();

    const vpcSubnets = subnets.filter((s) => s.vpcId === vpc.id);
    const byAz = new Map<string, string>();
    for (const s of vpcSubnets) {
      if (!byAz.has(s.az)) byAz.set(s.az, s.id);
    }
    const twoSubnets = [...byAz.values()].slice(0, 2);
    expect(twoSubnets.length).toBeGreaterThanOrEqual(2);

    // 2. Create Launch Template v1 + v2 and set v2 as default
    const lt = await asg.createLaunchTemplate(t, {
      name: "it-web-template",
      versionDescription: "v1",
      data: {
        imageId: "ami-0123456789abcdef0",
        instanceType: "t3.micro",
        securityGroupIds: [],
      },
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(lt.id).toMatch(/^lt-/);

    const v2 = await asg.createLaunchTemplateVersion(t, {
      id: lt.id,
      sourceVersion: "1",
      versionDescription: "v2",
      data: {
        imageId: "ami-0123456789abcdef0",
        instanceType: "t3.small",
        securityGroupIds: [],
      },
      setDefault: true,
    });
    expect(v2.versionNumber).toBe(2);

    const ltDetails = await asg.getLaunchTemplate(t, lt.id);
    expect(ltDetails.template.defaultVersionNumber).toBe(2);
    expect(ltDetails.versions.length).toBe(2);

    // 3. Create instance Target Group + ALB + HTTP:80 Listener + /ping fixed-response rule
    const instanceTg = await elb.createTargetGroup(t, {
      name: "it-web-tg",
      targetType: "instance",
      protocol: "HTTP",
      port: 80,
      vpcId: vpc.id,
      healthCheckEnabled: true,
      healthCheckPath: "/health",
      tags: [],
    });
    expect(instanceTg.arn).toContain(":targetgroup/it-web-tg/");

    const lbCreated = await elb.createLoadBalancer(t, {
      name: "it-web-alb",
      type: "application",
      scheme: "internet-facing",
      subnetIds: twoSubnets,
      securityGroupIds: [],
      deletionProtection: false,
      listeners: [
        {
          protocol: "HTTP",
          port: 80,
          defaultAction: { type: "forward", targetGroupArn: instanceTg.arn },
        },
      ],
      tags: [{ key: "App", value: "Port9297" }],
    });
    expect(lbCreated.arn).toContain(":loadbalancer/app/it-web-alb/");

    const activeLb = await waitFor(
      () => elb.getLoadBalancer(t, lbCreated.arn),
      (lb) => lb.state.toLowerCase() === "active" && lb.listeners.length === 1,
    );
    expect(activeLb.state.toLowerCase()).toBe("active");
    expect(activeLb.dnsName).toMatch(/^127\.0\.0\.1:\d+$/);
    const listenerArn = activeLb.listeners[0].arn;

    await elb.createListenerRule(t, {
      listenerArn,
      priority: 10,
      conditions: [{ field: "path-pattern", values: ["/ping"] }],
      action: {
        type: "fixed-response",
        statusCode: "200",
        contentType: "application/json",
        messageBody: '{"pong":true}',
      },
    });

    const pingResp = await elb.testAlbEndpoint(t, {
      loadBalancerArn: lbCreated.arn,
      method: "GET",
      path: "/ping",
    });
    expect(pingResp.status).toBe(200);
    expect(pingResp.body).toBe('{"pong":true}');

    // 4. Create Lambda function + lambda Target Group, register target (auto AddPermission), route /hello -> Lambda
    await lambda.createFunction(t, {
      name: "it-alb-hello",
      runtime: "nodejs22.x",
      architecture: "x86_64",
      roleArn: null,
      url: null,
      tags: [],
    });
    await lambda.deployFiles(t, "it-alb-hello", {
      "index.mjs": `export const handler = async (event) => ({
        statusCode: 200,
        statusDescription: "200 OK",
        isBase64Encoded: false,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ hello: "from-lambda", path: event.path }),
      });`,
    });
    const fnDetails = await lambda.getFunction(t, "it-alb-hello");

    const lambdaTg = await elb.createTargetGroup(t, {
      name: "it-lambda-tg",
      targetType: "lambda",
      healthCheckEnabled: false,
      tags: [],
    });
    await elb.registerTargets(t, {
      targetGroupArn: lambdaTg.arn,
      targetType: "lambda",
      targets: [{ id: fnDetails.config.arn }],
    });

    await elb.createListenerRule(t, {
      listenerArn,
      priority: 20,
      conditions: [{ field: "path-pattern", values: ["/hello"] }],
      action: { type: "forward", targetGroupArn: lambdaTg.arn },
    });

    const helloResp = await elb.testAlbEndpoint(t, {
      loadBalancerArn: lbCreated.arn,
      method: "GET",
      path: "/hello",
    });
    expect(helloResp.status).toBe(200);
    expect(JSON.parse(helloResp.body)).toEqual({ hello: "from-lambda", path: "/hello" });

    // 5. Create Auto Scaling Group attached to Launch Template & instance Target Group + TargetTracking CPU policy
    await asg.createAutoScalingGroup(t, {
      name: "it-web-asg",
      launchTemplateId: lt.id,
      launchTemplateVersion: "$Default",
      minSize: 1,
      desiredCapacity: 2,
      maxSize: 4,
      subnetIds: twoSubnets,
      targetGroupArns: [instanceTg.arn],
      healthCheckType: "ELB",
      healthCheckGracePeriod: 60,
      targetTrackingCpu: 50,
      tags: [{ key: "Tier", value: "Web" }],
    });

    const readyAsg = await waitFor(
      () => asg.getAutoScalingGroup(t, "it-web-asg"),
      (g) => g.instances.filter((i) => i.lifecycleState === "InService").length === 2,
    );
    expect(readyAsg.instances.length).toBe(2);
    expect(readyAsg.policies.length).toBe(1);
    expect(readyAsg.policies[0].alarms.length).toBeGreaterThanOrEqual(2);

    const tgWithInstances = await waitFor(
      () => elb.getTargetGroup(t, instanceTg.arn),
      (tg) => tg.targets.filter((x) => x.healthState.toLowerCase() === "healthy").length === 2,
    );
    expect(tgWithInstances.targets.filter((x) => x.healthState.toLowerCase() === "healthy").length).toBe(2);

    // Scale in to 1
    await asg.updateAutoScalingGroup(t, { name: "it-web-asg", minSize: 0, desiredCapacity: 1 });
    const scaledIn = await waitFor(
      () => asg.getAutoScalingGroup(t, "it-web-asg"),
      (g) => g.instances.length === 1,
    );
    expect(scaledIn.instances.length).toBe(1);

    // 6. Clean teardown
    await asg.deleteAutoScalingGroup(t, { name: "it-web-asg", forceDelete: true });
    await elb.deleteLoadBalancer(t, lbCreated.arn);
    await elb.deleteTargetGroup(t, instanceTg.arn);
    await elb.deleteTargetGroup(t, lambdaTg.arn);
    await asg.deleteLaunchTemplate(t, lt.id);
    await lambda.deleteFunction(t, "it-alb-hello");

    // 7. Verify recorded calls & generated snippets for elbv2, autoscaling, and ec2
    const calls = listCalls({ port });
    const elbCall = calls.find((c) => c.service === "elbv2" && c.operation === "CreateLoadBalancer" && c.ok);
    expect(elbCall).toBeTruthy();
    expect(elbCall!.snippets.cli).toContain("aws elbv2 create-load-balancer");
    expect(elbCall!.snippets.javascript).toContain("@aws-sdk/client-elastic-load-balancing-v2");
    expect(elbCall!.snippets.python).toContain('boto3.client("elbv2")');

    const asgCall = calls.find((c) => c.service === "autoscaling" && c.operation === "CreateAutoScalingGroup" && c.ok);
    expect(asgCall).toBeTruthy();
    expect(asgCall!.snippets.cli).toContain("aws autoscaling create-auto-scaling-group");
    expect(asgCall!.snippets.javascript).toContain("@aws-sdk/client-auto-scaling");
    expect(asgCall!.snippets.python).toContain('boto3.client("autoscaling")');

    const ec2Call = calls.find((c) => c.service === "ec2" && c.operation === "CreateLaunchTemplate" && c.ok);
    expect(ec2Call).toBeTruthy();
    expect(ec2Call!.snippets.cli).toContain("aws ec2 create-launch-template");
  }, 90_000);
});
