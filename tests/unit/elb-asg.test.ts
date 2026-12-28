import { describe, expect, it } from "vitest";
import {
  asgCapacityError,
  asgLifecycleIndicator,
  asgNameError,
  asgSubnetsError,
  formatActionSummary,
  formatConditionSummary,
  launchTemplateNameError,
  lbDimensionFromArn,
  lbStateIndicator,
  lbSubnetsError,
  listenerActionError,
  listenerRuleError,
  loadBalancerNameError,
  pollLb,
  targetGroupNameError,
  targetHealthIndicator,
} from "@/lib/elb-asg";

describe("ELB & Auto Scaling validators", () => {
  it("validates load balancer names", () => {
    expect(loadBalancerNameError("my-alb-1")).toBeNull();
    expect(loadBalancerNameError("")).toMatch(/Enter/);
    expect(loadBalancerNameError("a".repeat(33))).toMatch(/32/);
    expect(loadBalancerNameError("bad_name")).toMatch(/letters, digits, and hyphens/);
    expect(loadBalancerNameError("-leading")).toMatch(/hyphen/);
    expect(loadBalancerNameError("trailing-")).toMatch(/hyphen/);
    expect(loadBalancerNameError("internal-app")).toMatch(/internal-/);
  });

  it("validates target group names", () => {
    expect(targetGroupNameError("web-tg-1")).toBeNull();
    expect(targetGroupNameError("")).toMatch(/Enter/);
    expect(targetGroupNameError("a".repeat(33))).toMatch(/32/);
    expect(targetGroupNameError("bad.name")).toMatch(/letters, digits, and hyphens/);
    expect(targetGroupNameError("-bad")).toMatch(/hyphen/);
  });

  it("validates load balancer subnets per AZ", () => {
    expect(lbSubnetsError("application", ["us-east-1a", "us-east-1b"])).toBeNull();
    expect(lbSubnetsError("application", ["us-east-1a"])).toMatch(/two subnets/);
    expect(lbSubnetsError("application", ["us-east-1a", "us-east-1a"])).toMatch(/duplicate/);
    expect(lbSubnetsError("network", ["us-east-1a"])).toBeNull();
    expect(lbSubnetsError("network", [])).toMatch(/at least one/);
  });

  it("validates listener actions and rules", () => {
    expect(listenerActionError({ type: "forward", targetGroupArn: "arn:aws:elasticloadbalancing:us-east-1:000:targetgroup/tg/1" })).toBeNull();
    expect(listenerActionError({ type: "forward", targetGroupArn: "" })).toMatch(/target group/);
    expect(listenerActionError({ type: "fixed-response", statusCode: "200", contentType: "application/json", messageBody: "{}" })).toBeNull();
    expect(listenerActionError({ type: "fixed-response", statusCode: "99", contentType: "text/plain", messageBody: "" })).toMatch(/200 and 599/);
    expect(
      listenerActionError({
        type: "redirect",
        protocol: "HTTPS",
        port: "443",
        host: "#{host}",
        path: "/#{path}",
        query: "#{query}",
        statusCode: "HTTP_301",
      }),
    ).toBeNull();

    expect(
      listenerRuleError(
        10,
        [{ field: "path-pattern", values: ["/ping"] }],
        { type: "fixed-response", statusCode: "200", contentType: "application/json", messageBody: '{"pong":true}' },
      ),
    ).toBeNull();
    expect(
      listenerRuleError(0, [{ field: "path-pattern", values: ["/ping"] }], { type: "fixed-response", statusCode: "200", contentType: "text/plain", messageBody: "" }),
    ).toMatch(/1 and 50,000/);
    expect(
      listenerRuleError(10, [], { type: "fixed-response", statusCode: "200", contentType: "text/plain", messageBody: "" }),
    ).toMatch(/condition/);
  });

  it("validates launch template and ASG inputs", () => {
    expect(launchTemplateNameError("web-template_v1.0")).toBeNull();
    expect(launchTemplateNameError("")).toMatch(/Enter/);
    expect(launchTemplateNameError("ab")).toMatch(/3 to 128/);
    expect(launchTemplateNameError("bad name!")).toMatch(/only letters/);

    expect(asgNameError("web-asg-1")).toBeNull();
    expect(asgNameError("")).toMatch(/Enter/);
    expect(asgNameError("a".repeat(256))).toMatch(/255/);

    expect(asgCapacityError(1, 2, 4)).toBeNull();
    expect(asgCapacityError(0, 0, 0)).toBeNull();
    expect(asgCapacityError(-1, 0, 1)).toMatch(/negative/);
    expect(asgCapacityError(3, 3, 2)).toMatch(/Minimum capacity/);
    expect(asgCapacityError(1, 5, 4)).toMatch(/Desired capacity/);
    expect(asgCapacityError(1.5, 2, 3)).toMatch(/whole numbers/);

    expect(asgSubnetsError(["subnet-1"])).toBeNull();
    expect(asgSubnetsError([])).toMatch(/at least one subnet/);
  });
});

describe("ELB & Auto Scaling formatters and status indicators", () => {
  it("extracts CloudWatch LoadBalancer dimension from ARN", () => {
    expect(lbDimensionFromArn("arn:aws:elasticloadbalancing:us-east-1:000000000000:loadbalancer/app/my-alb/1234567890abcdef")).toBe(
      "app/my-alb/1234567890abcdef",
    );
    expect(lbDimensionFromArn("app/my-alb/1234")).toBe("app/my-alb/1234");
  });

  it("formats actions and conditions for human-readable summaries", () => {
    const tgArn = "arn:aws:elasticloadbalancing:us-east-1:000000000000:targetgroup/api-tg/abc";
    expect(formatActionSummary({ type: "forward", targetGroupArn: tgArn }, { [tgArn]: "api-tg" })).toBe("Forward to api-tg");
    expect(formatActionSummary({ type: "forward", targetGroupArn: tgArn })).toBe("Forward to api-tg");
    expect(formatActionSummary({ type: "fixed-response", statusCode: "200", contentType: "application/json", messageBody: "{}" })).toBe(
      "Return fixed response 200 (application/json)",
    );
    expect(
      formatActionSummary({
        type: "redirect",
        protocol: "HTTPS",
        port: "443",
        host: "#{host}",
        path: "/#{path}",
        query: "#{query}",
        statusCode: "HTTP_301",
      }),
    ).toBe("Redirect (301) to HTTPS://#{host}:443/#{path}");

    expect(formatConditionSummary([])).toContain("Default");
    expect(
      formatConditionSummary([
        { field: "path-pattern", values: ["/api/*", "/v1/*"] },
        { field: "http-request-method", values: ["GET"] },
      ]),
    ).toBe("Path is /api/* OR /v1/* AND HTTP method is GET");
  });

  it("maps load balancer, target health, and ASG lifecycle states", () => {
    expect(lbStateIndicator("active")).toEqual({ type: "success", label: "Active" });
    expect(lbStateIndicator("provisioning")).toEqual({ type: "in-progress", label: "Provisioning" });
    expect(lbStateIndicator("active_impaired")).toEqual({ type: "warning", label: "Active impaired" });
    expect(lbStateIndicator("failed")).toEqual({ type: "error", label: "Failed" });
    expect(pollLb(["active"])).toBe(0);
    expect(pollLb(["active", "provisioning"])).toBe(2000);

    expect(targetHealthIndicator("healthy")).toEqual({ type: "success", label: "Healthy" });
    expect(targetHealthIndicator("initial")).toEqual({ type: "in-progress", label: "Initial" });
    expect(targetHealthIndicator("unhealthy")).toEqual({ type: "error", label: "Unhealthy" });
    expect(targetHealthIndicator("unused")).toEqual({ type: "stopped", label: "Unused" });

    expect(asgLifecycleIndicator("InService")).toEqual({ type: "success", label: "InService" });
    expect(asgLifecycleIndicator("Pending:Wait")).toEqual({ type: "in-progress", label: "Pending:Wait" });
    expect(asgLifecycleIndicator("Terminating")).toEqual({ type: "in-progress", label: "Terminating" });
    expect(asgLifecycleIndicator("Standby")).toEqual({ type: "stopped", label: "Standby" });
  });
});
