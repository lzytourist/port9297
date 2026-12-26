import { describe, expect, it } from "vitest";
import {
  defaultImage,
  defaultLaunchForm,
  imageNameError,
  imageTitle,
  keyPairNameError,
  launchError,
  MY_IP,
  newRule,
  parsePorts,
  peerOf,
  portLabel,
  publicKeyError,
  ruleTypeOf,
  rulesError,
  sgNameError,
  statusCheckLabel,
  volumeSizeError,
  wizardRules,
  type LaunchForm,
} from "@/lib/ec2";

const ready = (patch: Partial<LaunchForm> = {}): LaunchForm => ({ ...defaultLaunchForm(1, new Date("2026-01-01T00:00:00Z")), imageId: "ami-1", instanceType: "t2.micro", vpcId: "vpc-1", ...patch });

describe("security group rules", () => {
  it("names a rule by its protocol and ports", () => {
    expect(ruleTypeOf({ protocol: "tcp", from: 22, to: 22 }).label).toBe("SSH");
    expect(ruleTypeOf({ protocol: "tcp", from: 443, to: 443 }).label).toBe("HTTPS");
    expect(ruleTypeOf({ protocol: "-1", from: -1, to: -1 }).label).toBe("All traffic");
    expect(ruleTypeOf({ protocol: "tcp", from: 0, to: 65535 }).label).toBe("All TCP");
    expect(ruleTypeOf({ protocol: "tcp", from: 8000, to: 8080 }).label).toBe("Custom TCP");
    expect(ruleTypeOf({ protocol: "udp", from: 53, to: 53 }).label).toBe("DNS (UDP)");
  });

  it("shows port ranges like the console", () => {
    expect(portLabel({ protocol: "-1", from: -1, to: -1 })).toBe("All");
    expect(portLabel({ protocol: "tcp", from: 22, to: 22 })).toBe("22");
    expect(portLabel({ protocol: "tcp", from: 8000, to: 8080 })).toBe("8000 - 8080");
    expect(parsePorts("8000-8080")).toEqual([8000, 8080]);
    expect(parsePorts(" 22 ")).toEqual([22, 22]);
    expect(parsePorts("abc")).toBeNull();
  });

  it("recognizes sources", () => {
    expect(peerOf("10.0.0.0/16")).toEqual({ kind: "cidr4", value: "10.0.0.0/16" });
    expect(peerOf("::/0")).toEqual({ kind: "cidr6", value: "::/0" });
    expect(peerOf("sg-0abc")).toEqual({ kind: "sg", value: "sg-0abc" });
    expect(peerOf("pl-12ab")).toEqual({ kind: "prefix", value: "pl-12ab" });
    expect(peerOf("10.0.0.0")).toBeNull();
    expect(peerOf("300.0.0.0/8")).toBeNull();
  });

  it("checks rule lists", () => {
    expect(rulesError([newRule("ssh", { kind: "cidr4", value: "0.0.0.0/0" })], "inbound")).toBeNull();
    expect(rulesError([newRule("ssh")], "inbound")).toMatch(/source/);
    expect(rulesError([newRule("ssh")], "outbound")).toMatch(/destination/);
    const custom = { ...newRule("custom-tcp", { kind: "cidr4", value: "0.0.0.0/0" }), from: 90, to: 80 };
    expect(rulesError([custom], "inbound")).toMatch(/port/);
    const r = newRule("http", { kind: "cidr4", value: "0.0.0.0/0" });
    expect(rulesError([r, r], "inbound")).toMatch(/same/);
  });

  it("checks group names", () => {
    expect(sgNameError("web")).toBeNull();
    expect(sgNameError("sg-web")).toMatch(/sg-/);
    expect(sgNameError("")).toMatch(/Enter/);
    expect(sgNameError("bad|name")).toMatch(/Valid characters/);
  });
});

describe("key pairs", () => {
  it("checks names", () => {
    expect(keyPairNameError("my-key")).toBeNull();
    expect(keyPairNameError(" padded")).toMatch(/leading or trailing/);
    expect(keyPairNameError("ключ")).toMatch(/ASCII/);
    expect(keyPairNameError("a".repeat(256))).toMatch(/255/);
  });

  it("accepts public keys and refuses private or DSA keys", () => {
    expect(publicKeyError("ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPwm user")).toBeNull();
    expect(publicKeyError("---- BEGIN SSH2 PUBLIC KEY ----\nAAAA\n---- END SSH2 PUBLIC KEY ----")).toBeNull();
    expect(publicKeyError("ssh-dss AAAA")).toMatch(/DSA/);
    expect(publicKeyError("-----BEGIN RSA PRIVATE KEY-----\nMII")).toMatch(/private key/);
    expect(publicKeyError("")).toMatch(/Enter/);
  });
});

describe("AMIs", () => {
  const images = [
    { name: "amzn2-ami-hvm-2.0.20241113.1-x86_64-gp2", architecture: "x86_64", createdAt: "2024-11-13", description: "" },
    { name: "al2023-ami-2023.6.20241121.0-kernel-6.1-x86_64", architecture: "x86_64", createdAt: "2024-11-21", description: "" },
    { name: "al2023-ami-2023.8.20251104.0-kernel-6.18-x86_64", architecture: "x86_64", createdAt: "2025-11-04", description: "" },
    { name: "al2023-ami-2023.8.20251104.0-kernel-6.18-arm64", architecture: "arm64", createdAt: "2025-11-04", description: "" },
    { name: "al2023-ami-minimal-2023.8.20251104.0-kernel-6.18-x86_64", architecture: "x86_64", createdAt: "2025-11-05", description: "" },
  ];

  it("starts the wizard with the newest Amazon Linux 2023 image for x86", () => {
    expect(defaultImage(images)?.name).toBe("al2023-ami-2023.8.20251104.0-kernel-6.18-x86_64");
  });

  it("titles images by family", () => {
    expect(imageTitle(images[0])).toBe("Amazon Linux 2 AMI");
    expect(imageTitle(images[2])).toBe("Amazon Linux 2023 AMI (kernel-6.18)");
    expect(imageTitle(images[4])).toBe("Amazon Linux 2023 minimal AMI (kernel-6.18)");
  });

  it("checks image names", () => {
    expect(imageNameError("web-server (v1)")).toBeNull();
    expect(imageNameError("ab")).toMatch(/3-128/);
    expect(imageNameError("bad!name")).toMatch(/Valid characters/);
  });
});

describe("launch an instance", () => {
  it("names the wizard's security group launch-wizard-N", () => {
    const f = defaultLaunchForm(3, new Date("2026-01-01T00:00:00Z"));
    expect(f.newGroup.name).toBe("launch-wizard-3");
    expect(f.newGroup.description).toBe("launch-wizard-3 created 2026-01-01T00:00:00.000Z");
  });

  it("turns the firewall checkboxes into rules", () => {
    const g = defaultLaunchForm(1).newGroup;
    expect(wizardRules(g).map((r) => [ruleTypeOf(r).label, r.peer.value])).toEqual([["SSH", "0.0.0.0/0"]]);
    expect(wizardRules({ ...g, sshSource: "myip", allowHttp: true, allowHttps: true }).map((r) => [ruleTypeOf(r).label, r.peer.value])).toEqual([
      ["SSH", MY_IP],
      ["HTTPS", "0.0.0.0/0"],
      ["HTTP", "0.0.0.0/0"],
    ]);
    expect(wizardRules({ ...g, allowSsh: false })).toEqual([]);
  });

  it("checks the form", () => {
    expect(launchError(ready())).toBeNull();
    expect(launchError(ready({ imageId: "" }))).toMatch(/AMI/);
    expect(launchError(ready({ name: "web", tags: [{ key: "Name", value: "x" }] }))).toMatch(/Name tag/);
    expect(launchError(ready({ firewall: "existing" }))).toMatch(/security group/);
    expect(launchError(ready({ newGroup: { ...ready().newGroup, sshSource: "custom", sshCidr: "nope" } }))).toMatch(/CIDR/);
    expect(launchError(ready({ volumeSize: 4, snapshotSize: 8 }))).toMatch(/between 8/);
    expect(launchError(ready({ hopLimit: 65 }))).toMatch(/hop limit/);
    expect(launchError(ready({ count: 0 }))).toMatch(/number of instances/);
  });

  it("sizes volumes by type", () => {
    expect(volumeSizeError(8, "gp3")).toBeNull();
    expect(volumeSizeError(100, "st1")).toMatch(/125/);
    expect(volumeSizeError(2000, "standard")).toMatch(/1024/);
  });
});

describe("status checks", () => {
  it("summarizes the two checks", () => {
    expect(statusCheckLabel({ state: "running", systemStatus: "ok", instanceStatus: "ok" })?.label).toBe("2/2 checks passed");
    expect(statusCheckLabel({ state: "running", systemStatus: "initializing", instanceStatus: "initializing" })?.label).toBe("Initializing");
    expect(statusCheckLabel({ state: "running", systemStatus: "ok", instanceStatus: "impaired" })?.label).toBe("1/2 checks passed");
    expect(statusCheckLabel({ state: "stopped" })).toBeNull();
  });
});
