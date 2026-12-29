import { rmdirSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CreateBucketCommand, DeleteBucketCommand, DeleteObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { getClient } from "@/server/aws/clients";
import { instanceDir } from "@/server/emulator/config";
import { startEmulator, stopEmulator } from "@/server/emulator/manager";
import { clearCalls, listCalls } from "@/server/recorder/recorder";
import * as acm from "@/server/services/acm";
import * as cf from "@/server/services/cloudfront";
import * as r53 from "@/server/services/route53";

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

describe("CloudFront & ACM (with Route 53 DNS validation & S3 OAC) against aws-emulator", () => {
  it("validates ACM cert via Route 53, imports self-signed PEM, runs live S3+OAC+Function CloudFront edge, resolves Route 53 CloudFront Alias, and cleans up", async () => {
    const t = { port, region: "us-east-1" };
    clearCalls(port);

    // 1. Route 53 hosted zone + ACM DNS-validated cert -> 1-click Route 53 CNAME -> auto-ISSUED
    const zone = await r53.createHostedZone(t, {
      name: "cdn-test.local",
      comment: "ACM + CloudFront test zone",
      privateZone: false,
      tags: [],
    });

    const requested = await acm.requestCertificate(t, {
      domainName: "assets.cdn-test.local",
      subjectAlternativeNames: ["*.cdn-test.local"],
      validationMethod: "DNS",
      keyAlgorithm: "RSA_2048",
      transparencyLogging: true,
      tags: [{ key: "Env", value: "Test" }],
    });
    expect(requested.arn).toContain(":certificate/");

    const pendingCert = await acm.getCertificate(t, requested.arn);
    expect(pendingCert.domainValidations.length).toBeGreaterThanOrEqual(1);
    expect(pendingCert.domainValidations[0].matchedZoneId).toBe(zone.id);

    const valRes = await acm.createValidationRecordsInRoute53(t, requested.arn);
    expect(valRes.createdCount).toBeGreaterThanOrEqual(1);

    const issuedCert = await waitFor(
      () => acm.getCertificate(t, requested.arn),
      (c) => c.status === "ISSUED",
    );
    expect(issuedCert.status).toBe("ISSUED");
    expect(issuedCert.tags).toContainEqual({ key: "Env", value: "Test" });

    // 2. Pure-Node self-signed PEM generation & ACM ImportCertificate
    const pem = acm.generateSelfSignedPem("imported.cdn-test.local");
    const imported = await acm.importCertificate(t, {
      certificatePem: pem.certificatePem,
      privateKeyPem: pem.privateKeyPem,
      tags: [{ key: "Kind", value: "Imported" }],
    });
    const importedDetails = await acm.getCertificate(t, imported.arn);
    expect(importedDetails.status).toBe("ISSUED");
    expect(importedDetails.type).toBe("IMPORTED");

    const allCerts = await acm.listCertificates(t);
    expect(allCerts.length).toBeGreaterThanOrEqual(2);

    // 3. S3 bucket + object + CloudFront Function (create -> test -> publish)
    const bucketName = "it-cf-site-bkt";
    const s3Client = await getClient("s3", port, t.region);
    await s3Client.send(new CreateBucketCommand({ Bucket: bucketName }));
    await s3Client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: "index.html",
        Body: Buffer.from("<h1>Hello CloudFront</h1>"),
        ContentType: "text/html",
      }),
    );

    const fnCode = `function handler(event) {
  var response = event.response;
  response.headers["x-port9297-edge"] = { value: "hit" };
  return response;
}`;
    const createdFn = await cf.createFunction(t, {
      name: "it-edge-hdr",
      comment: "Adds x-port9297-edge header",
      runtime: "cloudfront-js-2.0",
      code: fnCode,
      publish: false,
    });
    expect(createdFn.arn).toContain(":function/it-edge-hdr");

    const fnTest = await cf.testFunction(t, {
      name: "it-edge-hdr",
      stage: "DEVELOPMENT",
      eventJson: JSON.stringify({
        version: "1.0",
        context: { eventType: "viewer-response" },
        viewer: { ip: "127.0.0.1" },
        request: { method: "GET", uri: "/index.html", headers: {}, cookies: {}, querystring: {} },
        response: { statusCode: 200, statusDescription: "OK", headers: {}, cookies: {} },
      }),
    });
    expect(fnTest.errorMessage).toBe("");
    expect(fnTest.functionOutput).toContain("x-port9297-edge");

    const publishedFn = await cf.publishFunction(t, "it-edge-hdr");
    expect(publishedFn.stage).toBe("LIVE");

    // 4. Create CloudFront Distribution (S3 + OAC + auto bucket policy + ACM cert + Function + SPA 404 fallback)
    const distCreated = await cf.createDistribution(t, {
      origin: {
        kind: "s3",
        s3Bucket: bucketName,
        useOac: true,
        applyBucketPolicy: true,
      },
      defaultRootObject: "index.html",
      viewerProtocolPolicy: "allow-all",
      allowedMethods: "GET_HEAD",
      compress: true,
      functionAssociations: [{ eventType: "viewer-response", functionArn: publishedFn.arn }],
      customErrorResponses: [
        { errorCode: 404, responsePagePath: "/index.html", responseCode: "200", errorCachingMinTtl: 10 },
      ],
      priceClass: "PriceClass_All",
      aliases: ["assets.cdn-test.local"],
      acmCertificateArn: issuedCert.arn,
      comment: "Integration S3 CDN",
      enabled: true,
      tags: [{ key: "App", value: "Site" }],
    });
    expect(distCreated.id).toBeTruthy();
    expect(distCreated.domainName).toMatch(/^127\.0\.0\.1:\d+$/);

    const deployed = await waitFor(
      () => cf.getDistribution(t, distCreated.id),
      (d) => d.status === "Deployed",
    );
    expect(deployed.tags).toContainEqual({ key: "App", value: "Site" });
    expect(deployed.acmCertificateArn).toBe(issuedCert.arn);
    expect(deployed.origins[0].originAccessControlId).toBeTruthy();

    // 5. Hit live local CloudFront HTTP edge (root & SPA 404 route)
    const rootHit = await cf.testDistributionEndpoint(t, {
      distributionId: distCreated.id,
      method: "GET",
      path: "/",
    });
    expect(rootHit.status).toBe(200);
    expect(rootHit.body).toContain("Hello CloudFront");
    expect(rootHit.headers["x-port9297-edge"]).toBe("hit");

    // 6. Route 53 CloudFront Alias target discovery & live TestDNSAnswer
    const aliasTargets = await r53.listAliasTargets(t);
    const cfAlias = aliasTargets.find((a) => a.kind === "cloudfront" && a.dnsName === distCreated.domainName);
    expect(cfAlias).toBeTruthy();

    await r53.saveRecord(t, {
      zoneId: zone.id,
      zoneName: zone.name,
      record: {
        name: "assets",
        type: "A",
        routingPolicy: "SIMPLE",
        isAlias: true,
        values: [],
        aliasTarget: {
          hostedZoneId: cfAlias!.hostedZoneId,
          dnsName: cfAlias!.dnsName,
          evaluateTargetHealth: false,
        },
      },
    });
    const dnsAnswer = await r53.testDnsAnswer(t, {
      zoneId: zone.id,
      recordName: "assets.cdn-test.local",
      recordType: "A",
    });
    expect(dnsAnswer.responseCode).toBe("NOERROR");
    expect(dnsAnswer.recordData).toContain("127.0.0.1");

    // 7. Cache invalidation & CloudWatch AWS/CloudFront metrics
    const inv = await cf.createInvalidation(t, distCreated.id, ["/*"]);
    expect(inv.id).toBeTruthy();
    const metrics = await cf.getDistributionMetrics(t, distCreated.id);
    expect(metrics.length).toBeGreaterThanOrEqual(5);

    // 8. Clean teardown (auto-disable + delete distribution, OAC, function, certs, zone, bucket)
    const oacId = deployed.origins[0].originAccessControlId!;
    await cf.deleteDistribution(t, { id: distCreated.id, forceDisable: true });
    await cf.deleteOriginAccessControl(t, oacId);
    await cf.deleteFunction(t, "it-edge-hdr");
    await acm.deleteCertificate(t, requested.arn);
    await acm.deleteCertificate(t, imported.arn);
    await r53.deleteHostedZone(t, { id: zone.id, force: true });
    await s3Client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: "index.html" }));
    await s3Client.send(new DeleteBucketCommand({ Bucket: bucketName }));

    // 9. Verify recorded ACM and CloudFront SDK calls + snippets
    const calls = listCalls({ port });
    const acmCall = calls.find((c) => c.service === "acm" && c.operation === "RequestCertificate");
    const cfCall = calls.find((c) => c.service === "cloudfront" && c.operation === "CreateDistributionWithTags");
    expect(acmCall?.snippets.cli).toContain("aws acm request-certificate");
    expect(cfCall?.snippets.cli).toContain("aws cloudfront create-distribution-with-tags");
  }, 60_000);
});
