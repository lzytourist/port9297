import { describe, expect, it } from "vitest";
import {
  clusterNameFromArn,
  ecrImageTagError,
  ecrRepositoryNameError,
  ecsClusterNameError,
  ecsContainersError,
  ecsFamilyNameError,
  ecsServiceNameError,
  ecsStatusIndicator,
  FARGATE_CPU_MEMORY,
  lifecyclePolicyJsonError,
  policyJsonOrEmptyError,
  pollEcs,
  taskDefShort,
  taskIdFromArn,
} from "@/lib/containers";

describe("ECR & ECS validators", () => {
  it("validates ECR repository names and image tags", () => {
    expect(ecrRepositoryNameError("web/api")).toBeNull();
    expect(ecrRepositoryNameError("my-app_1.0")).toBeNull();
    expect(ecrRepositoryNameError("")).toMatch(/Enter/);
    expect(ecrRepositoryNameError("a")).toMatch(/2 to 256/);
    expect(ecrRepositoryNameError("Upper/Case")).toMatch(/lowercase/);
    expect(ecrRepositoryNameError("-leading")).toMatch(/lowercase/);

    expect(ecrImageTagError("v1.0.0")).toBeNull();
    expect(ecrImageTagError("latest")).toBeNull();
    expect(ecrImageTagError("")).toMatch(/Enter/);
    expect(ecrImageTagError("bad tag!")).toMatch(/only letters/);
  });

  it("validates ECS cluster, family, service, and container definitions", () => {
    expect(ecsClusterNameError("prod-cluster_1")).toBeNull();
    expect(ecsClusterNameError("")).toMatch(/Enter/);
    expect(ecsClusterNameError("bad.cluster")).toMatch(/only letters/);

    expect(ecsFamilyNameError("web-api")).toBeNull();
    expect(ecsFamilyNameError("")).toMatch(/Enter/);

    expect(ecsServiceNameError("api-svc")).toBeNull();
    expect(ecsServiceNameError("")).toMatch(/Enter/);

    expect(
      ecsContainersError([
        {
          name: "api",
          image: "nginx:latest",
          essential: true,
          portMappings: [{ containerPort: 8080, protocol: "tcp" }],
          environment: [],
        },
      ]),
    ).toBeNull();
    expect(ecsContainersError([])).toMatch(/at least one container/);
    expect(
      ecsContainersError([
        { name: "api", image: "nginx:latest", essential: false, portMappings: [], environment: [] },
      ]),
    ).toMatch(/essential/);
    expect(
      ecsContainersError([
        { name: "api", image: "", essential: true, portMappings: [], environment: [] },
      ]),
    ).toMatch(/image URI/);
    expect(
      ecsContainersError([
        { name: "api", image: "nginx", essential: true, portMappings: [{ containerPort: 99999, protocol: "tcp" }], environment: [] },
      ]),
    ).toMatch(/1 and 65535/);
    expect(
      ecsContainersError([
        { name: "dup", image: "nginx", essential: true, portMappings: [], environment: [] },
        { name: "dup", image: "nginx", essential: false, portMappings: [], environment: [] },
      ]),
    ).toMatch(/Duplicate/);
  });

  it("validates repository and lifecycle policy JSON", () => {
    expect(policyJsonOrEmptyError("")).toBeNull();
    expect(policyJsonOrEmptyError('{"Version":"2012-10-17","Statement":[]}')).toBeNull();
    expect(policyJsonOrEmptyError("{}")).toMatch(/Statement/);
    expect(policyJsonOrEmptyError("nope")).toMatch(/valid JSON/);

    expect(lifecyclePolicyJsonError("")).toBeNull();
    expect(lifecyclePolicyJsonError('{"rules":[]}')).toBeNull();
    expect(lifecyclePolicyJsonError("{}")).toMatch(/rules/);
    expect(lifecyclePolicyJsonError("{bad")).toMatch(/valid JSON/);
  });
});

describe("Fargate CPU/Memory matrix, ARN helpers, and status indicators", () => {
  it("provides valid Fargate CPU and memory combinations", () => {
    expect(FARGATE_CPU_MEMORY.length).toBe(5);
    expect(FARGATE_CPU_MEMORY[0].cpu).toBe("256");
    expect(FARGATE_CPU_MEMORY[0].memoryOptions.map((m) => m.value)).toEqual(["512", "1024", "2048"]);
  });

  it("parses ECS ARNs cleanly", () => {
    expect(taskIdFromArn("arn:aws:ecs:us-east-1:000000000000:task/prod-cluster/00000000000000000000000000000001")).toBe(
      "00000000000000000000000000000001",
    );
    expect(taskDefShort("arn:aws:ecs:us-east-1:000000000000:task-definition/web-api:2")).toBe("web-api:2");
    expect(taskDefShort("web-api:2")).toBe("web-api:2");
    expect(clusterNameFromArn("arn:aws:ecs:us-east-1:000000000000:cluster/prod-cluster")).toBe("prod-cluster");
  });

  it("maps statuses and polling intervals", () => {
    expect(ecsStatusIndicator("ACTIVE")).toEqual({ type: "success", label: "ACTIVE" });
    expect(ecsStatusIndicator("RUNNING")).toEqual({ type: "success", label: "RUNNING" });
    expect(ecsStatusIndicator("PROVISIONING")).toEqual({ type: "in-progress", label: "PROVISIONING" });
    expect(ecsStatusIndicator("PENDING")).toEqual({ type: "in-progress", label: "PENDING" });
    expect(ecsStatusIndicator("STOPPED")).toEqual({ type: "stopped", label: "STOPPED" });
    expect(ecsStatusIndicator("FAILED")).toEqual({ type: "error", label: "FAILED" });

    expect(pollEcs(["ACTIVE", "RUNNING"])).toBe(0);
    expect(pollEcs(["ACTIVE", "PENDING"])).toBe(2000);
    expect(pollEcs(["IN_PROGRESS"])).toBe(2000);
  });
});
