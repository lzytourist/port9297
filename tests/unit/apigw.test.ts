import { describe, expect, it } from "vitest";
import {
  authorizerError,
  corsError,
  corsFormFrom,
  corsOf,
  createApiStepError,
  defaultAuthorizer,
  defaultCreateApi,
  defaultIntegration,
  defaultStage,
  definitionError,
  functionOfUri,
  authorizerUri,
  integrationError,
  invokeUrl,
  routeKey,
  routePathError,
  splitRouteKey,
  stageError,
  suggestedRoute,
} from "@/lib/apigw";

const fn = "arn:aws:lambda:us-east-1:000000000000:function:hello";

describe("routes", () => {
  it("accepts the paths HTTP APIs accept", () => {
    for (const p of ["/", "/pets", "/pets/{id}", "/{proxy+}", "/a/{proxy+}", "$default"]) expect(routePathError(p)).toBeNull();
  });
  it("rejects bad paths", () => {
    expect(routePathError("pets")).toMatch(/starts with a slash/);
    expect(routePathError("/pets/")).toMatch(/end with a slash/);
    expect(routePathError("/{proxy+}/x")).toMatch(/last part/);
    expect(routePathError("/a{b}")).toMatch(/whole part/);
  });
  it("builds and splits route keys", () => {
    expect(routeKey("GET", "/pets")).toBe("GET /pets");
    expect(routeKey("GET", "$default")).toBe("$default");
    expect(splitRouteKey("ANY /a/{proxy+}")).toEqual({ method: "ANY", path: "/a/{proxy+}" });
  });
});

describe("integrations and authorizers", () => {
  it("checks integrations", () => {
    expect(integrationError(defaultIntegration())).toMatch(/Lambda function/);
    expect(integrationError({ ...defaultIntegration(), functionArn: fn })).toBeNull();
    expect(integrationError({ ...defaultIntegration(), kind: "http", url: "example.com" })).toMatch(/http/);
    expect(integrationError({ ...defaultIntegration(), functionArn: fn, timeoutMs: "40000" })).toMatch(/30,000/);
  });
  it("checks JWT and Lambda authorizers", () => {
    const jwt = { ...defaultAuthorizer(), name: "a", issuer: "https://issuer", audience: "app" };
    expect(authorizerError(jwt)).toBeNull();
    expect(authorizerError({ ...jwt, audience: "" })).toMatch(/audience/);
    expect(authorizerError({ ...jwt, issuer: "http://x" })).toMatch(/https/);
    expect(authorizerError({ ...defaultAuthorizer(), type: "REQUEST", name: "l" })).toMatch(/Lambda function/);
    expect(authorizerError({ ...defaultAuthorizer(), type: "REQUEST", name: "l", functionArn: fn, identitySource: "" })).toMatch(/Caching needs/);
  });
  it("reads the function from an authorizer URI", () => {
    expect(functionOfUri(authorizerUri("us-east-1", fn))).toBe(fn);
  });
});

describe("CORS and stages", () => {
  it("round-trips CORS", () => {
    const c = { allowOrigins: ["https://a.com"], allowHeaders: ["authorization"], allowMethods: ["GET"], exposeHeaders: [], maxAge: 300, allowCredentials: true };
    expect(corsOf(corsFormFrom(c))).toEqual(c);
    expect(corsError({ ...corsFormFrom(c), allowOrigins: "*" })).toMatch(/credentials/);
    expect(corsError({ ...corsFormFrom(c), allowOrigins: "a.com" })).toMatch(/http/);
  });
  it("checks stages", () => {
    expect(stageError({ ...defaultStage(), name: "$default" }, true)).toBeNull();
    expect(stageError({ ...defaultStage(), name: "dev stage" }, true)).toMatch(/stage name/);
    expect(stageError({ ...defaultStage(), name: "dev", logging: true }, true)).toMatch(/log group/);
    expect(stageError({ ...defaultStage(), name: "dev", variables: [{ key: "a-b", value: "1" }] }, true)).toMatch(/letters and numbers/);
  });
  it("serves $default from the base URL", () => {
    expect(invokeUrl("https://h/x", "$default")).toBe("https://h/x");
    expect(invokeUrl("https://h/x", "dev")).toBe("https://h/x/dev");
  });
});

describe("create API wizard", () => {
  it("suggests a route per integration", () => {
    expect(suggestedRoute({ ...defaultIntegration(), functionArn: fn })).toEqual({ method: "ANY", path: "/hello" });
    expect(suggestedRoute({ ...defaultIntegration(), kind: "http", url: "https://x" })).toEqual({ method: "ANY", path: "/" });
  });
  it("checks each step", () => {
    const f = { ...defaultCreateApi(), name: "api", integrations: [{ ...defaultIntegration(), functionArn: fn, key: "i1" }] };
    expect(createApiStepError({ ...f, name: "" }, 0)).toMatch(/name/);
    expect(createApiStepError({ ...f, routes: [{ method: "GET", path: "/a", target: "nope" }] }, 1)).toMatch(/integration target/);
    expect(createApiStepError({ ...f, routes: [{ method: "GET", path: "/a", target: "i1" }, { method: "GET", path: "/a", target: "i1" }] }, 1)).toMatch(/twice/);
    expect(createApiStepError({ ...f, stages: [{ name: "dev", autoDeploy: false }, { name: "dev", autoDeploy: true }] }, 2)).toMatch(/twice/);
  });
  it("checks definitions", () => {
    expect(definitionError("swagger: '2.0'")).toMatch(/OpenAPI 3/);
    expect(definitionError('{"openapi":"3.0.1"}')).toBeNull();
    expect(definitionError("openapi: 3.0.1\npaths: {}")).toBeNull();
  });
});
