import { describe, expect, it } from "vitest";
import { defaultVpcForm, nextFreeBlock, planVpc, routesError, subnetCidrError, TAGGABLE, targetKindOf, usableAddresses, vpcCidrError, vpcFormError } from "@/lib/vpc";

const AZS = ["us-east-1a", "us-east-1b", "us-east-1c", "us-east-1d"];

describe("VPC CIDR checks", () => {
  it("accepts /16 to /28 network addresses", () => {
    expect(vpcCidrError("10.0.0.0/16")).toBeNull();
    expect(vpcCidrError("192.168.0.0/28")).toBeNull();
    expect(vpcCidrError("10.0.0.0/15")).toMatch(/between \/16 and \/28/);
    expect(vpcCidrError("10.0.0.0/29")).toMatch(/between \/16 and \/28/);
    expect(vpcCidrError("10.0.0.1/16")).toMatch(/Use 10.0.0.0\/16/);
    expect(vpcCidrError("10.0.0.0")).toMatch(/Enter an IPv4 CIDR/);
    expect(vpcCidrError("300.0.0.0/16")).toMatch(/Enter an IPv4 CIDR/);
  });

  it("requires subnets inside the VPC and not overlapping", () => {
    expect(subnetCidrError("10.0.1.0/24", ["10.0.0.0/16"], [])).toBeNull();
    expect(subnetCidrError("192.168.0.0/24", ["10.0.0.0/16"], [])).toMatch(/isn't within/);
    expect(subnetCidrError("10.0.1.0/24", ["10.0.0.0/16"], ["10.0.0.0/20"])).toMatch(/overlaps with 10.0.0.0\/20/);
    expect(subnetCidrError("10.0.16.0/24", ["10.0.0.0/16"], ["10.0.0.0/20"])).toBeNull();
    expect(subnetCidrError("10.0.0.0/29", ["10.0.0.0/16"], [])).toMatch(/between \/16 and \/28/);
  });

  it("finds the next free block and counts usable addresses", () => {
    expect(nextFreeBlock("10.0.0.0/16", 24, [])).toBe("10.0.0.0/24");
    expect(nextFreeBlock("10.0.0.0/16", 24, ["10.0.0.0/24", "10.0.2.0/24"])).toBe("10.0.1.0/24");
    expect(nextFreeBlock("10.0.0.0/28", 28, ["10.0.0.0/28"])).toBeNull();
    expect(usableAddresses(24)).toBe(251);
    expect(usableAddresses(28)).toBe(11);
  });
});

describe("VPC and more", () => {
  it("plans the console's default resources and names", () => {
    const plan = planVpc(defaultVpcForm(), AZS);
    expect(plan.vpcName).toBe("project-vpc");
    expect(plan.azs).toEqual(["us-east-1a", "us-east-1b"]);
    expect(plan.subnets.map((s) => [s.name, s.cidr])).toEqual([
      ["project-subnet-public1-us-east-1a", "10.0.0.0/20"],
      ["project-subnet-public2-us-east-1b", "10.0.16.0/20"],
      ["project-subnet-private1-us-east-1a", "10.0.128.0/20"],
      ["project-subnet-private2-us-east-1b", "10.0.144.0/20"],
    ]);
    expect(plan.igwName).toBe("project-igw");
    expect(plan.publicRouteTable).toBe("project-rtb-public");
    expect(plan.privateRouteTables.map((r) => r.name)).toEqual(["project-rtb-private1-us-east-1a", "project-rtb-private2-us-east-1b"]);
    expect(plan.natGateways).toEqual([]);
    expect(plan.endpointName).toBe("project-vpce-s3");
  });

  it("plans NAT gateways in one AZ or one per AZ", () => {
    const f = { ...defaultVpcForm(), natGateways: "1az" as const };
    expect(planVpc(f, AZS).natGateways).toEqual([{ name: "project-nat-public1-us-east-1a", az: "us-east-1a", eipName: "project-eip-us-east-1a" }]);
    expect(planVpc({ ...f, natGateways: "per-az" }, AZS).natGateways.map((n) => n.az)).toEqual(["us-east-1a", "us-east-1b"]);
  });

  it("has no internet gateway without public subnets, and no names without auto-generation", () => {
    const plan = planVpc({ ...defaultVpcForm(), publicSubnets: 0, autoNames: false }, AZS);
    expect(plan.igwName).toBeUndefined();
    expect(plan.publicRouteTable).toBeUndefined();
    expect(plan.subnets.every((s) => s.name === "")).toBe(true);
  });

  it("uses customized AZs and subnet blocks", () => {
    const plan = planVpc({ ...defaultVpcForm(), azs: ["us-east-1c", "us-east-1d"], subnetCidrs: ["10.0.1.0/24"] }, AZS);
    expect(plan.subnets[0]).toMatchObject({ az: "us-east-1c", cidr: "10.0.1.0/24" });
    expect(plan.subnets[1].az).toBe("us-east-1d");
  });

  it("validates the form", () => {
    expect(vpcFormError(defaultVpcForm(), AZS)).toBeNull();
    expect(vpcFormError({ ...defaultVpcForm(), cidr: "10.0.0.0/8" }, AZS)).toMatch(/between \/16 and \/28/);
    expect(vpcFormError({ ...defaultVpcForm(), subnetCidrs: ["10.0.0.0/20", "10.0.0.0/20"] }, AZS)).toMatch(/Public subnet 2.*overlaps/);
    expect(vpcFormError({ ...defaultVpcForm(), name: "" }, AZS)).toMatch(/Enter a name/);
    expect(vpcFormError({ ...defaultVpcForm(), mode: "vpc-only", name: "" }, AZS)).toBeNull();
  });
});

describe("routes", () => {
  it("knows target kinds by prefix", () => {
    expect(targetKindOf("local")).toBe("local");
    expect(targetKindOf("igw-0abc")).toBe("igw");
    expect(targetKindOf("nat-0abc")).toBe("nat");
    expect(targetKindOf("i-0abc")).toBe("instance");
    expect(targetKindOf("vpce-0abc")).toBe("vpce");
  });

  it("validates destinations, targets and duplicates", () => {
    expect(routesError([{ destination: "0.0.0.0/0", target: "igw-1" }])).toBeNull();
    expect(routesError([{ destination: "nope", target: "igw-1" }])).toMatch(/destination/);
    expect(routesError([{ destination: "0.0.0.0/0", target: "" }])).toMatch(/Choose a target/);
    expect(routesError([{ destination: "0.0.0.0/0", target: "igw-1" }, { destination: "0.0.0.0/0", target: "nat-1" }])).toMatch(/more than one route/);
  });

  it("accepts VPC resource IDs for tags", () => {
    for (const id of ["vpc-0a", "subnet-0a", "rtb-0a", "igw-0a", "nat-0a", "eipalloc-0a", "i-0a"]) expect(TAGGABLE.test(id)).toBe(true);
    expect(TAGGABLE.test("bucket-1")).toBe(false);
  });
});
