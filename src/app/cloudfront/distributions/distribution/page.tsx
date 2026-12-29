"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import Checkbox from "@cloudscape-design/components/checkbox";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import LineChart from "@cloudscape-design/components/line-chart";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import ConfirmModal from "@/components/ConfirmModal";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { certHref } from "@/components/acm";
import {
  cfCrumbs,
  CfStatusBadge,
  CloudFrontTagsTab,
  copyable,
  distHref,
  EdgeTestModal,
  refreshCloudFront,
} from "@/components/cloudfront";
import { Field } from "@/components/s3";
import { FormModal } from "@/components/secrets";
import { api } from "@/lib/api";
import {
  MANAGED_CACHE_POLICIES,
  PRICE_CLASSES,
  VIEWER_PROTOCOL_POLICIES,
  type CacheBehaviorItem,
  type CachePolicyOption,
  type CloudFrontFunctionItem,
  type CloudFrontMetricSeries,
  type CustomErrorResponseItem,
  type DistributionDetails,
  type DistributionOriginItem,
  type OriginAccessControlItem,
  type PriceClass,
  type ViewerProtocolPolicy,
} from "@/lib/cloudfront";
import { formatDate } from "@/lib/format";

export default function DistributionDetailPage() {
  return (
    <Suspense>
      <DistributionDetailView />
    </Suspense>
  );
}

interface OptionsPayload {
  buckets: { name: string }[];
  loadBalancers: { name: string; dnsName: string; arn: string }[];
  certificates: { arn: string; domainName: string; status: string }[];
  originAccessControls: OriginAccessControlItem[];
  cachePolicies: CachePolicyOption[];
  functions: CloudFrontFunctionItem[];
}

function DistributionDetailView() {
  const params = useSearchParams();
  const id = params.get("id") ?? "";
  const router = useRouter();
  const run = useAction();
  const [busy, setBusy] = useState(false);

  const { data: dist, isLoading, mutate } = useApi<DistributionDetails>(
    id ? `/api/cloudfront/distribution?id=${encodeURIComponent(id)}` : null,
    { refreshInterval: (latest) => (latest?.status === "InProgress" ? 1500 : 0) },
  );
  const { data: metrics = [], mutate: mutateMetrics } = useApi<CloudFrontMetricSeries[]>(
    id ? `/api/cloudfront/distribution?id=${encodeURIComponent(id)}&metrics=1` : null,
  );
  const { data: opts } = useApi<OptionsPayload>("/api/cloudfront/distributions?options=1");

  const [testing, setTesting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [editingGeneral, setEditingGeneral] = useState(false);
  const [gComment, setGComment] = useState("");
  const [gRootObj, setGRootObj] = useState("");
  const [gPriceClass, setGPriceClass] = useState<PriceClass>("PriceClass_All");
  const [gAliases, setGAliases] = useState("");
  const [gCertArn, setGCertArn] = useState("");

  const [editingBehavior, setEditingBehavior] = useState(false);
  const [bOriginId, setBOriginId] = useState("");
  const [bViewerPolicy, setBViewerPolicy] = useState<ViewerProtocolPolicy>("allow-all");
  const [bMethods, setBMethods] = useState<CacheBehaviorItem["allowedMethods"]>("GET_HEAD");
  const [bCachePolicyId, setBCachePolicyId] = useState<string>(MANAGED_CACHE_POLICIES.CachingOptimized);
  const [bCompress, setBCompress] = useState(true);
  const [bReqFn, setBReqFn] = useState("");
  const [bResFn, setBResFn] = useState("");

  const [addingError, setAddingError] = useState(false);
  const [errCode, setErrCode] = useState("404");
  const [errPage, setErrPage] = useState("/index.html");
  const [errRespCode, setErrRespCode] = useState("200");
  const [errTtl, setErrTtl] = useState("10");

  const [creatingInv, setCreatingInv] = useState(false);
  const [invPaths, setInvPaths] = useState("/*");

  useBreadcrumbs(
    cfCrumbs(
      { text: "Distributions", href: "/cloudfront/distributions" },
      { text: dist?.id || id || "Distribution", href: distHref(id) },
    ),
  );

  if (!id) return <Alert type="warning">No distribution ID specified.</Alert>;
  if (isLoading && !dist) return <Box padding="l">Loading distribution…</Box>;
  if (!dist) return <Alert type="error">Distribution not found.</Alert>;

  const liveFunctions = (opts?.functions ?? []).filter((f) => f.stage === "LIVE");
  const issuedCerts = (opts?.certificates ?? []).filter((c) => c.status === "ISSUED");

  const openGeneral = () => {
    setGComment(dist.comment);
    setGRootObj(dist.defaultRootObject);
    setGPriceClass((dist.priceClass as PriceClass) || "PriceClass_All");
    setGAliases(dist.aliases.join("\n"));
    setGCertArn(dist.acmCertificateArn ?? "");
    setEditingGeneral(true);
  };

  const openDefaultBehavior = () => {
    const db = dist.defaultCacheBehavior;
    setBOriginId(db.targetOriginId || dist.origins[0]?.id || "");
    setBViewerPolicy((db.viewerProtocolPolicy as ViewerProtocolPolicy) || "allow-all");
    setBMethods(db.allowedMethods);
    setBCachePolicyId(db.cachePolicyId || MANAGED_CACHE_POLICIES.CachingOptimized);
    setBCompress(db.compress);
    setBReqFn(db.functionAssociations.find((a) => a.eventType === "viewer-request")?.functionArn ?? "");
    setBResFn(db.functionAssociations.find((a) => a.eventType === "viewer-response")?.functionArn ?? "");
    setEditingBehavior(true);
  };

  const allBehaviors: (CacheBehaviorItem & { isDefault?: boolean })[] = [
    { pathPattern: "Default (*)", ...dist.defaultCacheBehavior, isDefault: true },
    ...dist.cacheBehaviors,
  ];

  const policyName = (pid?: string) => opts?.cachePolicies.find((p) => p.id === pid)?.name || pid || "Legacy";

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={dist.comment || dist.arn}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button
              iconName="refresh"
              ariaLabel="Refresh"
              onClick={() => {
                void mutate();
                void mutateMetrics();
              }}
            />
            <Button variant="primary" onClick={() => setTesting(true)}>
              Test edge endpoint
            </Button>
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                await run(
                  () =>
                    api("/api/cloudfront/distribution", {
                      method: "PATCH",
                      body: JSON.stringify({ id: dist.id, kind: "toggle-enabled", enabled: !dist.enabled }),
                    }),
                  dist.enabled ? `Disabled ${dist.id}.` : `Enabled ${dist.id}.`,
                );
                setBusy(false);
                refreshCloudFront();
                void mutate();
              }}
            >
              {dist.enabled ? "Disable" : "Enable"}
            </Button>
            <Button onClick={() => setConfirmDelete(true)}>Delete</Button>
          </SpaceBetween>
        }
      >
        {dist.id}
      </Header>

      <Container
        header={
          <Header variant="h2" actions={<Button onClick={openGeneral}>Edit</Button>}>
            Details
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Distribution domain name (local edge)">
            {copyable(dist.domainName, "Edge endpoint")}
          </Field>
          <Field label="Status">
            <CfStatusBadge status={dist.status} enabled={dist.enabled} />
          </Field>
          <Field label="ARN">{copyable(dist.arn, "ARN")}</Field>
          <Field label="Alternate domain names (CNAMEs)">
            {dist.aliases.length ? dist.aliases.join(", ") : "-"}
          </Field>
          <Field label="Custom SSL certificate">
            {dist.acmCertificateArn ? (
              <ConsoleLink href={certHref(dist.acmCertificateArn)}>{dist.acmCertificateArn}</ConsoleLink>
            ) : (
              "Default CloudFront certificate"
            )}
          </Field>
          <Field label="Default root object">{dist.defaultRootObject || "-"}</Field>
          <Field label="Price class">{dist.priceClass}</Field>
          <Field label="HTTP version">{dist.httpVersion}</Field>
          <Field label="Last modified">{dist.lastModifiedTime ? formatDate(dist.lastModifiedTime) : "-"}</Field>
        </ColumnLayout>
      </Container>

      <Tabs
        tabs={[
          {
            id: "origins",
            label: `Origins (${dist.origins.length})`,
            content: (
              <Container header={<Header variant="h2">Origins</Header>}>
                <Table<DistributionOriginItem>
                  variant="embedded"
                  items={dist.origins}
                  columnDefinitions={[
                    { id: "id", header: "Origin ID", cell: (o) => <b>{o.id}</b> },
                    { id: "domain", header: "Origin domain", cell: (o) => o.domainName },
                    { id: "kind", header: "Type", cell: (o) => o.kind.toUpperCase() },
                    { id: "path", header: "Origin path", cell: (o) => o.originPath || "-" },
                    {
                      id: "oac",
                      header: "Origin access",
                      cell: (o) => (o.originAccessControlId ? `OAC (${o.originAccessControlId})` : "-"),
                    },
                    {
                      id: "actions",
                      header: "Actions",
                      cell: (o) =>
                        o.s3BucketName ? (
                          <Button
                            variant="inline-link"
                            loading={busy}
                            onClick={async () => {
                              setBusy(true);
                              await run(
                                () =>
                                  api("/api/cloudfront/distribution", {
                                    method: "PATCH",
                                    body: JSON.stringify({ id: dist.id, kind: "apply-oac-policy", bucketName: o.s3BucketName }),
                                  }),
                                `Applied CloudFront OAC policy to bucket ${o.s3BucketName}.`,
                              );
                              setBusy(false);
                            }}
                          >
                            Apply OAC bucket policy
                          </Button>
                        ) : (
                          "-"
                        ),
                    },
                  ]}
                  empty="No origins."
                />
              </Container>
            ),
          },
          {
            id: "behaviors",
            label: `Behaviors (${allBehaviors.length})`,
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={<Button onClick={openDefaultBehavior}>Edit default behavior</Button>}
                  >
                    Cache behaviors
                  </Header>
                }
              >
                <Table
                  variant="embedded"
                  items={allBehaviors}
                  columnDefinitions={[
                    { id: "pattern", header: "Path pattern", cell: (b) => <b>{b.pathPattern}</b> },
                    { id: "origin", header: "Origin", cell: (b) => b.targetOriginId },
                    { id: "viewer", header: "Viewer protocol", cell: (b) => b.viewerProtocolPolicy },
                    { id: "methods", header: "Allowed methods", cell: (b) => b.allowedMethods },
                    { id: "cachePolicy", header: "Cache policy", cell: (b) => policyName(b.cachePolicyId) },
                    {
                      id: "funcs",
                      header: "Function associations",
                      cell: (b) =>
                        b.functionAssociations.length
                          ? b.functionAssociations
                              .map((a) => `${a.eventType}: ${a.functionArn.split(":function/").pop()}`)
                              .join(", ")
                          : "-",
                    },
                  ]}
                />
              </Container>
            ),
          },
          {
            id: "errors",
            label: `Error pages (${dist.customErrorResponses.length})`,
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <SpaceBetween direction="horizontal" size="xs">
                        <Button
                          onClick={async () => {
                            const next: CustomErrorResponseItem[] = [
                              ...dist.customErrorResponses.filter((e) => e.errorCode !== 403 && e.errorCode !== 404),
                              { errorCode: 403, responsePagePath: "/index.html", responseCode: "200", errorCachingMinTtl: 10 },
                              { errorCode: 404, responsePagePath: "/index.html", responseCode: "200", errorCachingMinTtl: 10 },
                            ];
                            await run(
                              () =>
                                api("/api/cloudfront/distribution", {
                                  method: "PATCH",
                                  body: JSON.stringify({ id: dist.id, kind: "save-error-pages", errorPages: next }),
                                }),
                              "Added SPA 403/404 fallback to /index.html.",
                            );
                            void mutate();
                          }}
                        >
                          Add SPA 403/404 fallback
                        </Button>
                        <Button variant="primary" onClick={() => setAddingError(true)}>
                          Create custom error response
                        </Button>
                      </SpaceBetween>
                    }
                  >
                    Custom error responses
                  </Header>
                }
              >
                <Table<CustomErrorResponseItem>
                  variant="embedded"
                  items={dist.customErrorResponses}
                  columnDefinitions={[
                    { id: "code", header: "HTTP error code", cell: (e) => e.errorCode },
                    { id: "path", header: "Response page path", cell: (e) => e.responsePagePath || "-" },
                    { id: "respCode", header: "HTTP response code", cell: (e) => e.responseCode || "-" },
                    { id: "ttl", header: "Minimum TTL (s)", cell: (e) => e.errorCachingMinTtl ?? "-" },
                    {
                      id: "del",
                      header: "Action",
                      cell: (e) => (
                        <Button
                          variant="inline-link"
                          onClick={async () => {
                            const next = dist.customErrorResponses.filter((x) => x.errorCode !== e.errorCode);
                            await run(
                              () =>
                                api("/api/cloudfront/distribution", {
                                  method: "PATCH",
                                  body: JSON.stringify({ id: dist.id, kind: "save-error-pages", errorPages: next }),
                                }),
                              `Removed custom error response for HTTP ${e.errorCode}.`,
                            );
                            void mutate();
                          }}
                        >
                          Remove
                        </Button>
                      ),
                    },
                  ]}
                  empty="No custom error responses configured."
                />
              </Container>
            ),
          },
          {
            id: "invalidations",
            label: `Invalidations (${dist.invalidations.length})`,
            content: (
              <Container
                header={
                  <Header
                    variant="h2"
                    actions={
                      <Button
                        variant="primary"
                        onClick={() => {
                          setInvPaths("/*");
                          setCreatingInv(true);
                        }}
                      >
                        Create invalidation
                      </Button>
                    }
                  >
                    Invalidations
                  </Header>
                }
              >
                <Table
                  variant="embedded"
                  items={dist.invalidations}
                  columnDefinitions={[
                    { id: "id", header: "Invalidation ID", cell: (i) => copyable(i.id, "Invalidation ID") },
                    { id: "status", header: "Status", cell: (i) => <CfStatusBadge status={i.status} /> },
                    { id: "paths", header: "Object paths", cell: (i) => (i.paths.length ? i.paths.join(", ") : "-") },
                    { id: "time", header: "Created", cell: (i) => (i.createTime ? formatDate(i.createTime) : "-") },
                  ]}
                  empty="No cache invalidations yet."
                />
              </Container>
            ),
          },
          {
            id: "monitoring",
            label: "Monitoring",
            content: (
              <SpaceBetween size="m">
                <Alert type="info">
                  CloudWatch metrics from namespace <b>AWS/CloudFront</b> (dimensions{" "}
                  <code>DistributionId={dist.id}</code>, <code>Region=Global</code>). Send traffic via{" "}
                  <b>Test edge endpoint</b> and refresh to see datapoints.
                </Alert>
                <ColumnLayout columns={2}>
                  {metrics.map((m) => (
                    <Container key={m.id} header={<Header variant="h3">{m.label}</Header>}>
                      <LineChart
                        height={180}
                        hideFilter
                        series={[
                          {
                            title: m.label,
                            type: "line",
                            data: m.timestamps.map((ts, idx) => ({ x: new Date(ts), y: m.values[idx] ?? 0 })),
                          },
                        ]}
                        xScaleType="time"
                        yTitle={m.unit}
                        empty={
                          <Box textAlign="center" color="inherit">
                            No datapoints in the last hour.
                          </Box>
                        }
                      />
                    </Container>
                  ))}
                </ColumnLayout>
              </SpaceBetween>
            ),
          },
          {
            id: "tags",
            label: `Tags (${dist.tags.length})`,
            content: <CloudFrontTagsTab distributionId={dist.id} tags={dist.tags} onSaved={() => void mutate()} />,
          },
        ]}
      />

      <EdgeTestModal
        visible={testing}
        distributionId={dist.id}
        domainName={dist.domainName}
        defaultHost={dist.aliases[0]}
        onDismiss={() => {
          setTesting(false);
          void mutateMetrics();
        }}
      />

      {editingGeneral && (
        <FormModal
          title="Edit distribution settings"
          submitLabel="Save changes"
          onDismiss={() => setEditingGeneral(false)}
          onSubmit={async (runModal) => {
            const aliases = gAliases
              .split(/[\n,]/)
              .map((s) => s.trim())
              .filter(Boolean);
            const res = await runModal(
              () =>
                api("/api/cloudfront/distribution", {
                  method: "PATCH",
                  body: JSON.stringify({
                    id: dist.id,
                    kind: "general",
                    comment: gComment,
                    defaultRootObject: gRootObj,
                    priceClass: gPriceClass,
                    aliases,
                    acmCertificateArn: gCertArn || undefined,
                  }),
                }),
              "Updated distribution settings.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditingGeneral(false);
              refreshCloudFront();
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Description">
              <Input value={gComment} onChange={({ detail }) => setGComment(detail.value)} />
            </FormField>
            <FormField label="Default root object">
              <Input value={gRootObj} onChange={({ detail }) => setGRootObj(detail.value)} placeholder="index.html" />
            </FormField>
            <FormField label="Price class">
              <Select
                selectedOption={{ label: gPriceClass, value: gPriceClass }}
                onChange={({ detail }) => setGPriceClass(detail.selectedOption.value as PriceClass)}
                options={PRICE_CLASSES.map((p) => ({ label: p, value: p }))}
              />
            </FormField>
            <FormField label="Alternate domain names (one per line)">
              <Textarea rows={2} value={gAliases} onChange={({ detail }) => setGAliases(detail.value)} />
            </FormField>
            <FormField label="Custom SSL certificate (ACM)">
              <Select
                selectedOption={
                  gCertArn
                    ? { label: issuedCerts.find((c) => c.arn === gCertArn)?.domainName ?? gCertArn, value: gCertArn }
                    : { label: "Default CloudFront certificate", value: "" }
                }
                onChange={({ detail }) => setGCertArn(detail.selectedOption.value ?? "")}
                options={[
                  { label: "Default CloudFront certificate", value: "" },
                  ...issuedCerts.map((c) => ({ label: `${c.domainName} (${c.status})`, value: c.arn })),
                ]}
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {editingBehavior && (
        <FormModal
          title="Edit default cache behavior"
          submitLabel="Save changes"
          onDismiss={() => setEditingBehavior(false)}
          onSubmit={async (runModal) => {
            const functionAssociations = [
              ...(bReqFn ? [{ eventType: "viewer-request" as const, functionArn: bReqFn }] : []),
              ...(bResFn ? [{ eventType: "viewer-response" as const, functionArn: bResFn }] : []),
            ];
            const res = await runModal(
              () =>
                api("/api/cloudfront/distribution", {
                  method: "PATCH",
                  body: JSON.stringify({
                    id: dist.id,
                    kind: "save-default-behavior",
                    behavior: {
                      targetOriginId: bOriginId,
                      viewerProtocolPolicy: bViewerPolicy,
                      allowedMethods: bMethods,
                      cachePolicyId: bCachePolicyId,
                      compress: bCompress,
                      functionAssociations,
                    },
                  }),
                }),
              "Updated default cache behavior.",
              { inlineError: true },
            );
            if (res.ok) {
              setEditingBehavior(false);
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="Origin">
              <Select
                selectedOption={bOriginId ? { label: bOriginId, value: bOriginId } : null}
                onChange={({ detail }) => setBOriginId(detail.selectedOption.value ?? "")}
                options={dist.origins.map((o) => ({ label: `${o.id} (${o.domainName})`, value: o.id }))}
              />
            </FormField>
            <FormField label="Viewer protocol policy">
              <Select
                selectedOption={{ label: bViewerPolicy, value: bViewerPolicy }}
                onChange={({ detail }) => setBViewerPolicy(detail.selectedOption.value as ViewerProtocolPolicy)}
                options={VIEWER_PROTOCOL_POLICIES.map((v) => ({ label: v, value: v }))}
              />
            </FormField>
            <FormField label="Allowed HTTP methods">
              <Select
                selectedOption={{ label: bMethods, value: bMethods }}
                onChange={({ detail }) => setBMethods(detail.selectedOption.value as CacheBehaviorItem["allowedMethods"])}
                options={[
                  { label: "GET_HEAD", value: "GET_HEAD" },
                  { label: "GET_HEAD_OPTIONS", value: "GET_HEAD_OPTIONS" },
                  { label: "ALL", value: "ALL" },
                ]}
              />
            </FormField>
            <FormField label="Cache policy">
              <Select
                selectedOption={{ label: policyName(bCachePolicyId), value: bCachePolicyId }}
                onChange={({ detail }) => setBCachePolicyId(detail.selectedOption.value ?? MANAGED_CACHE_POLICIES.CachingOptimized)}
                options={(opts?.cachePolicies ?? []).map((p) => ({ label: p.name, value: p.id }))}
              />
            </FormField>
            <Checkbox checked={bCompress} onChange={({ detail }) => setBCompress(detail.checked)}>
              Compress objects automatically
            </Checkbox>
            <FormField label="Viewer request CloudFront Function">
              <Select
                selectedOption={
                  bReqFn
                    ? { label: liveFunctions.find((f) => f.arn === bReqFn)?.name ?? bReqFn, value: bReqFn }
                    : { label: "None", value: "" }
                }
                onChange={({ detail }) => setBReqFn(detail.selectedOption.value ?? "")}
                options={[
                  { label: "None", value: "" },
                  ...liveFunctions.map((f) => ({ label: f.name, value: f.arn })),
                ]}
              />
            </FormField>
            <FormField label="Viewer response CloudFront Function">
              <Select
                selectedOption={
                  bResFn
                    ? { label: liveFunctions.find((f) => f.arn === bResFn)?.name ?? bResFn, value: bResFn }
                    : { label: "None", value: "" }
                }
                onChange={({ detail }) => setBResFn(detail.selectedOption.value ?? "")}
                options={[
                  { label: "None", value: "" },
                  ...liveFunctions.map((f) => ({ label: f.name, value: f.arn })),
                ]}
              />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {addingError && (
        <FormModal
          title="Create custom error response"
          submitLabel="Save"
          onDismiss={() => setAddingError(false)}
          onSubmit={async (runModal) => {
            const code = Number(errCode) || 404;
            const next: CustomErrorResponseItem[] = [
              ...dist.customErrorResponses.filter((e) => e.errorCode !== code),
              {
                errorCode: code,
                responsePagePath: errPage.trim() || "/index.html",
                responseCode: errRespCode.trim() || "200",
                errorCachingMinTtl: Number(errTtl) || 10,
              },
            ];
            const res = await runModal(
              () =>
                api("/api/cloudfront/distribution", {
                  method: "PATCH",
                  body: JSON.stringify({ id: dist.id, kind: "save-error-pages", errorPages: next }),
                }),
              `Saved custom error response for HTTP ${code}.`,
              { inlineError: true },
            );
            if (res.ok) {
              setAddingError(false);
              void mutate();
            }
            return res;
          }}
        >
          <SpaceBetween size="m">
            <FormField label="HTTP error code">
              <Select
                selectedOption={{ label: errCode, value: errCode }}
                onChange={({ detail }) => setErrCode(detail.selectedOption.value ?? "404")}
                options={["400", "403", "404", "405", "500", "502", "503", "504"].map((c) => ({ label: c, value: c }))}
              />
            </FormField>
            <FormField label="Response page path">
              <Input value={errPage} onChange={({ detail }) => setErrPage(detail.value)} placeholder="/index.html" />
            </FormField>
            <FormField label="HTTP response code">
              <Input value={errRespCode} onChange={({ detail }) => setErrRespCode(detail.value)} placeholder="200" />
            </FormField>
            <FormField label="Error caching minimum TTL (seconds)">
              <Input type="number" value={errTtl} onChange={({ detail }) => setErrTtl(detail.value)} />
            </FormField>
          </SpaceBetween>
        </FormModal>
      )}

      {creatingInv && (
        <FormModal
          title="Create invalidation"
          submitLabel="Create invalidation"
          onDismiss={() => setCreatingInv(false)}
          onSubmit={async (runModal) => {
            const paths = invPaths
              .split("\n")
              .map((s) => s.trim())
              .filter(Boolean);
            const res = await runModal(
              () =>
                api("/api/cloudfront/distribution", {
                  method: "PATCH",
                  body: JSON.stringify({ id: dist.id, kind: "invalidate", paths }),
                }),
              "Created cache invalidation.",
              { inlineError: true },
            );
            if (res.ok) {
              setCreatingInv(false);
              void mutate();
            }
            return res;
          }}
        >
          <FormField label="Object paths (one per line)" description="Use /* to invalidate all cached objects.">
            <Textarea rows={4} value={invPaths} onChange={({ detail }) => setInvPaths(detail.value)} placeholder="/*" />
          </FormField>
        </FormModal>
      )}

      <ConfirmModal
        visible={confirmDelete}
        title={`Delete distribution ${dist.id}?`}
        confirmLabel="Disable & Delete"
        onDismiss={() => setConfirmDelete(false)}
        onConfirm={async () => {
          const res = await run(
            () =>
              api("/api/cloudfront/distribution", {
                method: "DELETE",
                body: JSON.stringify({ id: dist.id, forceDisable: true }),
              }),
            `Deleted distribution ${dist.id}.`,
          );
          if (res.ok) {
            refreshCloudFront();
            router.push("/cloudfront/distributions");
          }
        }}
      >
        This automatically disables (if enabled) and permanently deletes distribution <b>{dist.id}</b>.
      </ConfirmModal>
    </SpaceBetween>
  );
}
