import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as ec2 from "@/server/services/ec2";
import * as ecr from "@/server/services/ecr";
import * as ecs from "@/server/services/ecs";
import * as elb from "@/server/services/elb";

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

describe("Amazon ECR and Amazon ECS against aws-emulator", () => {
  it("pushes real OCI images to ECR, deploys an ECS Fargate Service attached to an ALB IP target group, updates the service, runs/stops standalone tasks, and cleans up", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Create ECR repository, push v1.0.0 & latest via layer upload + PutImage, set policies
    const repo = await ecr.createRepository(t, {
      name: "web/api",
      tagMutability: "MUTABLE",
      scanOnPush: true,
      encryptionType: "AES256",
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(repo.uri).toContain("/web/api");

    const img1 = await ecr.pushSampleImage(t, { repositoryName: "web/api", imageTag: "v1.0.0", exposedPort: 8080 });
    expect(img1.digest).toMatch(/^sha256:/);
    await ecr.pushSampleImage(t, { repositoryName: "web/api", imageTag: "latest", exposedPort: 8080, label: "v2" });

    await ecr.updateRepository(t, {
      name: "web/api",
      kind: "lifecycle",
      policyText: JSON.stringify({
        rules: [
          {
            rulePriority: 1,
            description: "Keep last 10",
            selection: { tagStatus: "any", countType: "imageCountMoreThan", countNumber: 10 },
            action: { type: "expire" },
          },
        ],
      }),
    });
    await ecr.updateRepository(t, {
      name: "web/api",
      kind: "policy",
      policyText: JSON.stringify({
        Version: "2012-10-17",
        Statement: [
          {
            Sid: "AllowPull",
            Effect: "Allow",
            Principal: { AWS: "000000000000" },
            Action: ["ecr:GetDownloadUrlForLayer", "ecr:BatchGetImage"],
          },
        ],
      }),
    });

    const repoDetails = await ecr.getRepository(t, "web/api");
    const allTags = repoDetails.images.flatMap((i) => i.tags);
    expect(allTags).toContain("v1.0.0");
    expect(allTags).toContain("latest");
    expect(repoDetails.lifecyclePolicy).toContain("Keep last 10");
    expect(repoDetails.repositoryPolicy).toContain("AllowPull");
    expect(repoDetails.pushCommands.push).toContain(`${repo.uri}:latest`);

    // 2. Discover default VPC + 2 subnets, create IP Target Group + ALB + Listener
    const [vpcs, subnets] = await Promise.all([ec2.listVpcs(t), ec2.listSubnets(t)]);
    const vpc = vpcs.find((v) => v.isDefault) ?? vpcs[0];
    const byAz = new Map<string, string>();
    for (const s of subnets.filter((x) => x.vpcId === vpc.id)) {
      if (!byAz.has(s.az)) byAz.set(s.az, s.id);
    }
    const twoSubnets = [...byAz.values()].slice(0, 2);
    expect(twoSubnets.length).toBeGreaterThanOrEqual(2);

    const ipTg = await elb.createTargetGroup(t, {
      name: "it-ecs-ip-tg",
      targetType: "ip",
      protocol: "HTTP",
      port: 8080,
      vpcId: vpc.id,
      healthCheckEnabled: true,
      tags: [],
    });
    const alb = await elb.createLoadBalancer(t, {
      name: "it-ecs-alb",
      type: "application",
      scheme: "internet-facing",
      subnetIds: twoSubnets,
      securityGroupIds: [],
      deletionProtection: false,
      listeners: [{ protocol: "HTTP", port: 80, defaultAction: { type: "forward", targetGroupArn: ipTg.arn } }],
      tags: [],
    });

    // 3. Create ECS Cluster & register Task Definition v1 and v2 (auto executionRoleArn + awslogs)
    await ecs.createCluster(t, {
      name: "it-prod-cluster",
      containerInsights: true,
      capacityProviders: ["FARGATE", "FARGATE_SPOT"],
      tags: [{ key: "Tier", value: "App" }],
    });

    const td1 = await ecs.registerTaskDefinition(t, {
      family: "it-web-api",
      cpu: "256",
      memory: "512",
      executionRoleArn: "auto",
      containers: [
        {
          name: "api",
          image: `${repo.uri}:v1.0.0`,
          essential: true,
          portMappings: [{ containerPort: 8080, protocol: "tcp" }],
          environment: [{ name: "NODE_ENV", value: "production" }],
          logGroup: "/ecs/it-web-api",
          logStreamPrefix: "api",
        },
      ],
      tags: [],
    });
    expect(td1.id).toBe("it-web-api:1");

    const td2 = await ecs.registerTaskDefinition(t, {
      family: "it-web-api",
      cpu: "512",
      memory: "1024",
      executionRoleArn: "auto",
      containers: [
        {
          name: "api",
          image: `${repo.uri}:latest`,
          essential: true,
          portMappings: [{ containerPort: 8080, protocol: "tcp" }],
          environment: [{ name: "NODE_ENV", value: "production" }],
        },
      ],
      tags: [],
    });
    expect(td2.id).toBe("it-web-api:2");

    // 4. Create ECS Fargate Service attached to ALB IP Target Group -> verify 2 RUNNING tasks + target registration
    await ecs.createService(t, {
      cluster: "it-prod-cluster",
      serviceName: "it-api-svc",
      taskDefinition: "it-web-api:1",
      desiredCount: 2,
      subnetIds: twoSubnets,
      securityGroupIds: [],
      assignPublicIp: true,
      loadBalancers: [{ targetGroupArn: ipTg.arn, containerName: "api", containerPort: 8080 }],
      tags: [],
    });

    const runningSvc = await waitFor(
      () => ecs.getService(t, { cluster: "it-prod-cluster", service: "it-api-svc" }),
      (s) => s.runningCount === 2 && s.tasks.filter((x) => x.lastStatus === "RUNNING").length === 2,
    );
    expect(runningSvc.runningCount).toBe(2);
    expect(runningSvc.tasks.filter((x) => x.lastStatus === "RUNNING").every((x) => Boolean(x.privateIp))).toBe(true);

    const tgState = await waitFor(
      () => elb.getTargetGroup(t, ipTg.arn),
      (g) => g.targets.length === 2,
    );
    expect(tgState.targets.length).toBe(2);

    // 5. Rolling update to revision 2 + desiredCount 1
    await ecs.updateService(t, {
      cluster: "it-prod-cluster",
      service: "it-api-svc",
      taskDefinition: "it-web-api:2",
      desiredCount: 1,
      forceNewDeployment: true,
    });
    const updatedSvc = await waitFor(
      () => ecs.getService(t, { cluster: "it-prod-cluster", service: "it-api-svc" }),
      (s) => s.desiredCount === 1 && s.runningCount === 1,
    );
    expect(updatedSvc.taskDefinition).toContain("it-web-api:2");

    // 6. Run & stop a standalone Fargate task
    const runRes = await ecs.runTask(t, {
      cluster: "it-prod-cluster",
      taskDefinition: "it-web-api:2",
      count: 1,
      subnetIds: [twoSubnets[0]],
      securityGroupIds: [],
      assignPublicIp: true,
    });
    expect(runRes.taskArns.length).toBe(1);
    await ecs.stopTask(t, { cluster: "it-prod-cluster", task: runRes.taskArns[0], reason: "Integration test stop" });

    // 7. Clean teardown
    await ecs.deleteService(t, { cluster: "it-prod-cluster", service: "it-api-svc" });
    await ecs.deregisterTaskDefinition(t, "it-web-api:1");
    await ecs.deregisterTaskDefinition(t, "it-web-api:2");
    await ecs.deleteCluster(t, "it-prod-cluster");
    await elb.deleteLoadBalancer(t, alb.arn);
    await elb.deleteTargetGroup(t, ipTg.arn);
    await ecr.deleteRepository(t, { name: "web/api", force: true });

    // 8. Verify recorded ECR & ECS calls and generated snippets
    const calls = listCalls({ port });
    const ecrCall = calls.find((c) => c.service === "ecr" && c.operation === "CreateRepository" && c.ok);
    expect(ecrCall).toBeTruthy();
    expect(ecrCall!.snippets.cli).toContain("aws ecr create-repository");
    expect(ecrCall!.snippets.javascript).toContain("@aws-sdk/client-ecr");
    expect(ecrCall!.snippets.python).toContain('boto3.client("ecr")');

    const ecsCall = calls.find((c) => c.service === "ecs" && c.operation === "CreateService" && c.ok);
    expect(ecsCall).toBeTruthy();
    expect(ecsCall!.snippets.cli).toContain("aws ecs create-service");
    expect(ecsCall!.snippets.javascript).toContain("@aws-sdk/client-ecs");
    expect(ecsCall!.snippets.python).toContain('boto3.client("ecs")');
  }, 90_000);
});
