"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import RadioGroup from "@cloudscape-design/components/radio-group";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { cfCrumbs, distHref, refreshCloudFront } from "@/components/cloudfront";
import { S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import {
  distributionFormError,
  MANAGED_CACHE_POLICIES,
  PRICE_CLASSES,
  VIEWER_PROTOCOL_POLICIES,
  type CacheBehaviorItem,
  type CachePolicyOption,
  type CloudFrontFunctionItem,
  type OriginAccessControlItem,
  type OriginKind,
  type PriceClass,
  type TagPair,
  type ViewerProtocolPolicy,
} from "@/lib/cloudfront";

interface CreateOptions {
  buckets: { name: string }[];
  loadBalancers: { name: string; dnsName: string; arn: string }[];
  certificates: { arn: string; domainName: string; status: string }[];
  originAccessControls: OriginAccessControlItem[];
  cachePolicies: CachePolicyOption[];
  functions: CloudFrontFunctionItem[];
}

export default function CreateDistributionPage() {
  useBreadcrumbs(
    cfCrumbs(
      { text: "Distributions", href: "/cloudfront/distributions" },
      { text: "Create distribution", href: "/cloudfront/distributions/create" },
    ),
  );
  const router = useRouter();
  const { region } = useInstance();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: opts } = useApi<CreateOptions>("/api/cloudfront/distributions?options=1");

  const [originKind, setOriginKind] = useState<OriginKind>("s3");
  const [s3Bucket, setS3Bucket] = useState("");
  const [useOac, setUseOac] = useState(true);
  const [oacId, setOacId] = useState("");
  const [applyBucketPolicy, setApplyBucketPolicy] = useState(true);
  const [albDnsName, setAlbDnsName] = useState("");
  const [customDomain, setCustomDomain] = useState("");
  const [customPort, setCustomPort] = useState("80");
  const [originPath, setOriginPath] = useState("");

  const [viewerProtocolPolicy, setViewerProtocolPolicy] = useState<ViewerProtocolPolicy>("allow-all");
  const [allowedMethods, setAllowedMethods] = useState<CacheBehaviorItem["allowedMethods"]>("GET_HEAD");
  const [cachePolicyId, setCachePolicyId] = useState<string>(MANAGED_CACHE_POLICIES.CachingOptimized);
  const [compress, setCompress] = useState(true);
  const [viewerReqFnArn, setViewerReqFnArn] = useState("");
  const [viewerResFnArn, setViewerResFnArn] = useState("");

  const [spaFallback, setSpaFallback] = useState(false);
  const [priceClass, setPriceClass] = useState<PriceClass>("PriceClass_All");
  const [aliasesText, setAliasesText] = useState("");
  const [acmCertificateArn, setAcmCertificateArn] = useState("");
  const [defaultRootObject, setDefaultRootObject] = useState("index.html");
  const [comment, setComment] = useState("");
  const [tags, setTags] = useState<TagPair[]>([]);
  const [error, setError] = useState<string | null>(null);

  const liveFunctions = (opts?.functions ?? []).filter((f) => f.stage === "LIVE");
  const issuedCerts = (opts?.certificates ?? []).filter((c) => c.status === "ISSUED");

  const submit = async () => {
    const aliases = aliasesText
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
    const httpPort = Number(customPort) || 80;
    const problem = distributionFormError({
      originKind,
      s3Bucket,
      albDnsName,
      customDomain,
      httpPort,
      aliases,
      acmCertificateArn,
    });
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);

    const functionAssociations = [
      ...(viewerReqFnArn ? [{ eventType: "viewer-request" as const, functionArn: viewerReqFnArn }] : []),
      ...(viewerResFnArn ? [{ eventType: "viewer-response" as const, functionArn: viewerResFnArn }] : []),
    ];
    const customErrorResponses = spaFallback
      ? [
          { errorCode: 403, responsePagePath: "/index.html", responseCode: "200", errorCachingMinTtl: 10 },
          { errorCode: 404, responsePagePath: "/index.html", responseCode: "200", errorCachingMinTtl: 10 },
        ]
      : [];

    setBusy(true);
    const res = await run(
      () =>
        api<{ id: string }>("/api/cloudfront/distributions", {
          method: "POST",
          body: JSON.stringify({
            origin: {
              kind: originKind,
              s3Bucket: originKind === "s3" ? s3Bucket : undefined,
              useOac: originKind === "s3" ? useOac : false,
              originAccessControlId: originKind === "s3" && useOac ? oacId || undefined : undefined,
              applyBucketPolicy: originKind === "s3" && useOac ? applyBucketPolicy : false,
              albDnsName: originKind === "alb" ? albDnsName : undefined,
              customDomain: originKind === "custom" ? customDomain : undefined,
              httpPort,
              originPath: originPath.trim() || undefined,
            },
            defaultRootObject: defaultRootObject.trim() || undefined,
            viewerProtocolPolicy,
            allowedMethods,
            cachePolicyId,
            compress,
            functionAssociations,
            customErrorResponses,
            priceClass,
            aliases,
            acmCertificateArn: acmCertificateArn || undefined,
            comment: comment.trim() || undefined,
            enabled: true,
            tags: tags.filter((t) => t.key.trim()),
          }),
        }),
      (d) => `Created distribution ${d.id}.`,
    );
    setBusy(false);

    if (res.ok && res.value.id) {
      refreshCloudFront();
      router.push(distHref(res.value.id));
    }
  };

  return (
    <Form
      header={
        <Header
          variant="h1"
          description="Create a CloudFront web distribution backed by an S3 bucket (with SigV4 OAC), an Application Load Balancer, or a custom HTTP origin."
        >
          Create distribution
        </Header>
      }
      errorText={error}
      actions={
        <SpaceBetween direction="horizontal" size="xs">
          <Button variant="link" onClick={() => router.push("/cloudfront/distributions")}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void submit()}>
            Create distribution
          </Button>
        </SpaceBetween>
      }
    >
      <SpaceBetween size="l">
        <Container header={<Header variant="h2">Origin</Header>}>
          <SpaceBetween size="m">
            <FormField label="Origin type">
              <RadioGroup
                value={originKind}
                onChange={({ detail }) => setOriginKind(detail.value as OriginKind)}
                items={[
                  { value: "s3", label: "Amazon S3 bucket", description: "Serve static assets from a local S3 bucket." },
                  { value: "alb", label: "Application Load Balancer", description: "Front an active local ELBv2 ALB." },
                  { value: "custom", label: "Custom HTTP/HTTPS origin", description: "Specify a host/IP and port." },
                ]}
              />
            </FormField>

            {originKind === "s3" && (
              <SpaceBetween size="m">
                <FormField label="S3 bucket">
                  <Select
                    selectedOption={s3Bucket ? { label: s3Bucket, value: s3Bucket } : null}
                    onChange={({ detail }) => setS3Bucket(detail.selectedOption.value ?? "")}
                    options={(opts?.buckets ?? []).map((b) => ({
                      label: b.name,
                      value: b.name,
                      description: `${b.name}.s3.${region}.amazonaws.com`,
                    }))}
                    placeholder="Select an S3 bucket"
                    empty="No S3 buckets found. Create one in S3 first."
                  />
                </FormField>

                <Checkbox checked={useOac} onChange={({ detail }) => setUseOac(detail.checked)}>
                  Use Origin Access Control (OAC) — recommended for private S3 buckets
                </Checkbox>

                {useOac && (
                  <SpaceBetween size="s">
                    <FormField label="Origin Access Control">
                      <Select
                        selectedOption={
                          oacId
                            ? {
                                label: opts?.originAccessControls.find((o) => o.id === oacId)?.name ?? oacId,
                                value: oacId,
                              }
                            : { label: "Create a new OAC automatically", value: "" }
                        }
                        onChange={({ detail }) => setOacId(detail.selectedOption.value ?? "")}
                        options={[
                          { label: "Create a new OAC automatically", value: "" },
                          ...(opts?.originAccessControls ?? []).map((o) => ({
                            label: `${o.name} (${o.id})`,
                            value: o.id,
                            description: `${o.originType} · ${o.signingProtocol} · ${o.signingBehavior}`,
                          })),
                        ]}
                      />
                    </FormField>
                    <Checkbox
                      checked={applyBucketPolicy}
                      onChange={({ detail }) => setApplyBucketPolicy(detail.checked)}
                    >
                      Automatically update the S3 bucket policy to allow CloudFront OAC reads (s3:GetObject)
                    </Checkbox>
                  </SpaceBetween>
                )}
              </SpaceBetween>
            )}

            {originKind === "alb" && (
              <FormField label="Application Load Balancer">
                <Select
                  selectedOption={
                    albDnsName
                      ? {
                          label: opts?.loadBalancers.find((l) => l.dnsName === albDnsName)?.name ?? albDnsName,
                          value: albDnsName,
                        }
                      : null
                  }
                  onChange={({ detail }) => setAlbDnsName(detail.selectedOption.value ?? "")}
                  options={(opts?.loadBalancers ?? []).map((l) => ({
                    label: l.name,
                    value: l.dnsName,
                    description: l.dnsName,
                  }))}
                  placeholder="Select an Application Load Balancer"
                  empty="No active ALBs found."
                />
              </FormField>
            )}

            {originKind === "custom" && (
              <ColumnLayout columns={2}>
                <FormField label="Origin domain or IP" description="Example: 127.0.0.1 or 127.0.0.1:8080">
                  <Input
                    value={customDomain}
                    onChange={({ detail }) => setCustomDomain(detail.value)}
                    placeholder="127.0.0.1"
                  />
                </FormField>
                <FormField label="HTTP port">
                  <Input
                    type="number"
                    value={customPort}
                    onChange={({ detail }) => setCustomPort(detail.value)}
                    placeholder="80"
                  />
                </FormField>
              </ColumnLayout>
            )}

            <FormField label="Origin path - optional" description="Optional prefix appended to origin requests (e.g. /public).">
              <Input value={originPath} onChange={({ detail }) => setOriginPath(detail.value)} placeholder="/public" />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Default cache behavior & CloudFront Functions</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Viewer protocol policy">
                <Select
                  selectedOption={{ label: viewerProtocolPolicy, value: viewerProtocolPolicy }}
                  onChange={({ detail }) => setViewerProtocolPolicy(detail.selectedOption.value as ViewerProtocolPolicy)}
                  options={VIEWER_PROTOCOL_POLICIES.map((v) => ({ label: v, value: v }))}
                />
              </FormField>
              <FormField label="Allowed HTTP methods">
                <Select
                  selectedOption={{
                    label:
                      allowedMethods === "ALL"
                        ? "GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE"
                        : allowedMethods === "GET_HEAD_OPTIONS"
                          ? "GET, HEAD, OPTIONS"
                          : "GET, HEAD",
                    value: allowedMethods,
                  }}
                  onChange={({ detail }) =>
                    setAllowedMethods(detail.selectedOption.value as CacheBehaviorItem["allowedMethods"])
                  }
                  options={[
                    { label: "GET, HEAD", value: "GET_HEAD" },
                    { label: "GET, HEAD, OPTIONS", value: "GET_HEAD_OPTIONS" },
                    { label: "GET, HEAD, OPTIONS, PUT, POST, PATCH, DELETE", value: "ALL" },
                  ]}
                />
              </FormField>
            </ColumnLayout>

            <FormField label="Cache policy">
              <Select
                selectedOption={
                  (opts?.cachePolicies ?? []).find((p) => p.id === cachePolicyId)
                    ? {
                        label: (opts?.cachePolicies ?? []).find((p) => p.id === cachePolicyId)!.name,
                        value: cachePolicyId,
                      }
                    : { label: "Managed-CachingOptimized", value: MANAGED_CACHE_POLICIES.CachingOptimized }
                }
                onChange={({ detail }) => setCachePolicyId(detail.selectedOption.value ?? MANAGED_CACHE_POLICIES.CachingOptimized)}
                options={(opts?.cachePolicies ?? []).map((p) => ({
                  label: p.name,
                  value: p.id,
                  description: p.comment || p.type,
                }))}
              />
            </FormField>

            <Checkbox checked={compress} onChange={({ detail }) => setCompress(detail.checked)}>
              Compress objects automatically
            </Checkbox>

            <ColumnLayout columns={2}>
              <FormField label="Viewer request CloudFront Function - optional">
                <Select
                  selectedOption={
                    viewerReqFnArn
                      ? { label: liveFunctions.find((f) => f.arn === viewerReqFnArn)?.name ?? viewerReqFnArn, value: viewerReqFnArn }
                      : { label: "No association", value: "" }
                  }
                  onChange={({ detail }) => setViewerReqFnArn(detail.selectedOption.value ?? "")}
                  options={[
                    { label: "No association", value: "" },
                    ...liveFunctions.map((f) => ({ label: f.name, value: f.arn, description: f.runtime })),
                  ]}
                />
              </FormField>
              <FormField label="Viewer response CloudFront Function - optional">
                <Select
                  selectedOption={
                    viewerResFnArn
                      ? { label: liveFunctions.find((f) => f.arn === viewerResFnArn)?.name ?? viewerResFnArn, value: viewerResFnArn }
                      : { label: "No association", value: "" }
                  }
                  onChange={({ detail }) => setViewerResFnArn(detail.selectedOption.value ?? "")}
                  options={[
                    { label: "No association", value: "" },
                    ...liveFunctions.map((f) => ({ label: f.name, value: f.arn, description: f.runtime })),
                  ]}
                />
              </FormField>
            </ColumnLayout>

            <Checkbox checked={spaFallback} onChange={({ detail }) => setSpaFallback(detail.checked)}>
              Add SPA custom error responses (403 & 404 → /index.html with HTTP 200)
            </Checkbox>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Settings</Header>}>
          <SpaceBetween size="m">
            <ColumnLayout columns={2}>
              <FormField label="Price class">
                <Select
                  selectedOption={{ label: priceClass, value: priceClass }}
                  onChange={({ detail }) => setPriceClass(detail.selectedOption.value as PriceClass)}
                  options={PRICE_CLASSES.map((p) => ({ label: p, value: p }))}
                />
              </FormField>
              <FormField label="Default root object - optional" description="Example: index.html">
                <Input
                  value={defaultRootObject}
                  onChange={({ detail }) => setDefaultRootObject(detail.value)}
                  placeholder="index.html"
                />
              </FormField>
            </ColumnLayout>

            <FormField
              label="Alternate domain names (CNAMEs) - optional"
              description="Enter one domain per line (for example, cdn.example.com)."
            >
              <Textarea
                rows={2}
                value={aliasesText}
                onChange={({ detail }) => setAliasesText(detail.value)}
                placeholder="cdn.example.com"
              />
            </FormField>

            <FormField
              label="Custom SSL certificate (ACM) - optional"
              description={
                <span>
                  Attach an issued certificate from <ConsoleLink href="/acm">Certificate Manager (ACM)</ConsoleLink>.
                </span>
              }
            >
              <Select
                selectedOption={
                  acmCertificateArn
                    ? {
                        label: issuedCerts.find((c) => c.arn === acmCertificateArn)?.domainName ?? acmCertificateArn,
                        value: acmCertificateArn,
                      }
                    : { label: "Default CloudFront certificate", value: "" }
                }
                onChange={({ detail }) => setAcmCertificateArn(detail.selectedOption.value ?? "")}
                options={[
                  { label: "Default CloudFront certificate", value: "" },
                  ...issuedCerts.map((c) => ({
                    label: `${c.domainName} (${c.status})`,
                    value: c.arn,
                    description: c.arn,
                  })),
                ]}
              />
            </FormField>

            {issuedCerts.length === 0 && (
              <Alert type="info">
                No issued ACM certificates yet. You can{" "}
                <ConsoleLink href="/acm/request">request a DNS-validated certificate</ConsoleLink> or{" "}
                <ConsoleLink href="/acm/import">import a self-signed PEM</ConsoleLink>.
              </Alert>
            )}

            <FormField label="Description - optional">
              <Input
                value={comment}
                onChange={({ detail }) => setComment(detail.value)}
                placeholder="Static site distribution"
              />
            </FormField>
          </SpaceBetween>
        </Container>

        <Container header={<Header variant="h2">Tags - optional</Header>}>
          <S3TagsEditor tags={tags} onChange={setTags} max={50} />
        </Container>
      </SpaceBetween>
    </Form>
  );
}
