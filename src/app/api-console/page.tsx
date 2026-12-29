"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCollection } from "@cloudscape-design/collection-hooks";
import Alert from "@cloudscape-design/components/alert";
import Badge from "@cloudscape-design/components/badge";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import Textarea from "@cloudscape-design/components/textarea";
import TextFilter from "@cloudscape-design/components/text-filter";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi } from "@/components/InstanceProvider";
import { useAction, useBreadcrumbs } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import type { CuratedConsoleEntry } from "@/lib/platform";
import type { Snippets } from "@/lib/snippets";

interface CatalogSummaryResponse {
  source: "botocore" | "sdk-fallback";
  awsCliAvailable: boolean;
  services: {
    id: string;
    fullName: string;
    curatedHref: string | null;
    hasSdkClient: boolean;
  }[];
  notImplementedCalls: { service: string; operation: string; time: string }[];
  curatedConsoles: CuratedConsoleEntry[];
}

interface ServiceDetailResponse {
  id: string;
  fullName: string;
  apiVersion: string;
  protocol: string;
  documentation: string;
  curatedHref: string | null;
  hasSdkClient: boolean;
  operations: { name: string; cliName: string; summary: string }[];
}

interface OperationDetailResponse {
  service: string;
  operation: string;
  cliService: string;
  cliOperation: string;
  hasSdkClient: boolean;
  documentation: string;
  fields: { name: string; type: string; required: boolean; documentation: string }[];
  skeleton: Record<string, unknown>;
  requiredSkeleton: Record<string, unknown>;
  snippets: Snippets;
}

interface InvokeResponse {
  ok: boolean;
  engine: "sdk-v3" | "aws-cli";
  notImplemented: boolean;
  httpStatus?: number;
  durationMs: number;
  output?: unknown;
  errorCode?: string;
  errorMessage?: string;
  snippets: Snippets;
}

function ApiConsoleView() {
  useBreadcrumbs([{ text: "Generic API console", href: "/api-console" }]);
  const searchParams = useSearchParams();
  const initialService = searchParams.get("service") ?? "sts";
  const run = useAction();

  const { data: catalog, isLoading: loadingCatalog, mutate: mutateCatalog } =
    useApi<CatalogSummaryResponse>("/api/api-console/catalog");

  const [service, setService] = useState(initialService);
  const [operation, setOperation] = useState(initialService === "sts" ? "GetCallerIdentity" : "");
  const [payloadDraft, setPayloadDraft] = useState<string | null>(null);
  const [invoking, setInvoking] = useState(false);
  const [result, setResult] = useState<InvokeResponse | null>(null);

  const { data: svcDetail, isLoading: loadingSvc } = useApi<ServiceDetailResponse>(
    service ? `/api/api-console/catalog?service=${encodeURIComponent(service)}` : null,
  );
  const { data: opDetail, isLoading: loadingOp } = useApi<OperationDetailResponse>(
    service && operation
      ? `/api/api-console/catalog?service=${encodeURIComponent(service)}&operation=${encodeURIComponent(operation)}`
      : null,
  );

  const effectivePayload =
    payloadDraft ??
    (opDetail ? JSON.stringify(opDetail.requiredSkeleton ?? {}, null, 2) : "{}");

  const { items: matrixItems, filteredItemsCount, collectionProps, filterProps } = useCollection(
    catalog?.curatedConsoles ?? [],
    {
      filtering: {
        filteringFunction: (c, q) =>
          c.name.toLowerCase().includes(q.toLowerCase()) ||
          c.category.toLowerCase().includes(q.toLowerCase()) ||
          c.highlights.toLowerCase().includes(q.toLowerCase()),
      },
    },
  );

  const serviceOptions = (catalog?.services ?? []).map((s) => ({
    value: s.id,
    label: s.id,
    description: s.curatedHref ? `${s.fullName} · Curated console` : s.fullName,
  }));

  const opOptions = (svcDetail?.operations ?? []).map((o) => ({
    value: o.name,
    label: o.name,
    description: o.summary || o.cliName,
  }));

  const handleInvoke = async () => {
    if (!service || !operation) return;
    setInvoking(true);
    const res = await run(
      () =>
        api<InvokeResponse>("/api/api-console/invoke", {
          method: "POST",
          body: JSON.stringify({ service, operation, payload: effectivePayload }),
        }),
      (r) =>
        r.ok
          ? `${service}.${operation} succeeded (${r.durationMs} ms via ${r.engine}).`
          : r.notImplemented
            ? `${service}.${operation} is not implemented in aws-emulator yet (HTTP 501).`
            : `${service}.${operation} returned ${r.errorCode ?? "an error"}.`,
    );
    setInvoking(false);
    if (res.ok) {
      setResult(res.value);
      void mutateCatalog();
    }
  };

  const snippets = result?.snippets ?? opDetail?.snippets;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          description="Explore and invoke any AWS service & operation against your local emulator, with live docs, generated JSON skeletons, and Support Matrix."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              {catalog && (
                <Badge color="blue">
                  {catalog.services.length} services ({catalog.source})
                </Badge>
              )}
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => void mutateCatalog()} />
            </SpaceBetween>
          }
        >
          Generic API console &amp; support matrix
        </Header>
      }
    >
      <Tabs
        tabs={[
          {
            id: "explorer",
            label: "API Explorer",
            content: (
              <SpaceBetween size="l">
                <Container
                  header={
                    <Header
                      variant="h2"
                      actions={
                        svcDetail?.curatedHref ? (
                          <ConsoleLink href={svcDetail.curatedHref}>Open curated {svcDetail.fullName} console</ConsoleLink>
                        ) : undefined
                      }
                    >
                      Select service &amp; operation
                    </Header>
                  }
                >
                  <SpaceBetween size="m">
                    <ColumnLayout columns={2}>
                      <FormField label="AWS service">
                        <Select
                          filteringType="auto"
                          statusType={loadingCatalog ? "loading" : "finished"}
                          placeholder="Search 400+ AWS services"
                          selectedOption={
                            serviceOptions.find((o) => o.value === service) ??
                            (service ? { value: service, label: service } : null)
                          }
                          options={serviceOptions}
                          onChange={({ detail }) => {
                            const next = detail.selectedOption.value ?? "";
                            setService(next);
                            setOperation("");
                            setPayloadDraft(null);
                            setResult(null);
                          }}
                        />
                      </FormField>
                      <FormField label="Operation">
                        <Select
                          filteringType="auto"
                          statusType={loadingSvc ? "loading" : "finished"}
                          placeholder="Search operations"
                          empty="Select a service first"
                          selectedOption={
                            opOptions.find((o) => o.value === operation) ??
                            (operation ? { value: operation, label: operation } : null)
                          }
                          options={opOptions}
                          onChange={({ detail }) => {
                            setOperation(detail.selectedOption.value ?? "");
                            setPayloadDraft(null);
                            setResult(null);
                          }}
                        />
                      </FormField>
                    </ColumnLayout>

                    {opDetail && (
                      <SpaceBetween size="s">
                        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                          <Badge color={opDetail.hasSdkClient ? "green" : "grey"}>
                            {opDetail.hasSdkClient ? "In-process AWS SDK v3" : "AWS CLI v2 execFile"}
                          </Badge>
                          <Box variant="code" fontSize="body-s">
                            aws {opDetail.cliService} {opDetail.cliOperation}
                          </Box>
                        </SpaceBetween>
                        {opDetail.documentation && (
                          <Box variant="p" color="text-body-secondary">
                            {opDetail.documentation}
                          </Box>
                        )}
                      </SpaceBetween>
                    )}
                  </SpaceBetween>
                </Container>

                {opDetail && (
                  <Container
                    header={
                      <Header
                        variant="h2"
                        actions={
                          <SpaceBetween direction="horizontal" size="xs">
                            <Button
                              onClick={() =>
                                setPayloadDraft(JSON.stringify(opDetail.requiredSkeleton ?? {}, null, 2))
                              }
                            >
                              Required fields only
                            </Button>
                            <Button
                              onClick={() => setPayloadDraft(JSON.stringify(opDetail.skeleton ?? {}, null, 2))}
                            >
                              Fill full JSON skeleton
                            </Button>
                            <Button
                              variant="primary"
                              loading={invoking}
                              disabled={loadingOp}
                              onClick={() => void handleInvoke()}
                            >
                              Run operation
                            </Button>
                          </SpaceBetween>
                        }
                      >
                        Request payload (JSON)
                      </Header>
                    }
                  >
                    <SpaceBetween size="m">
                      <Textarea
                        rows={8}
                        value={effectivePayload}
                        ariaLabel="Request JSON payload"
                        onChange={({ detail }) => setPayloadDraft(detail.value)}
                      />

                      {opDetail.fields.length > 0 && (
                        <Table
                          variant="embedded"
                          items={opDetail.fields.slice(0, 20)}
                          header={
                            <Header variant="h3" counter={`(${opDetail.fields.length})`}>
                              Top-level input parameters
                            </Header>
                          }
                          columnDefinitions={[
                            {
                              id: "name",
                              header: "Parameter",
                              cell: (f) => (
                                <SpaceBetween direction="horizontal" size="xs">
                                  <b>{f.name}</b>
                                  {f.required && <Badge color="red">required</Badge>}
                                </SpaceBetween>
                              ),
                            },
                            { id: "type", header: "Type", cell: (f) => f.type },
                            { id: "doc", header: "Description", cell: (f) => f.documentation || "-" },
                          ]}
                        />
                      )}
                    </SpaceBetween>
                  </Container>
                )}

                {result && (
                  <Container
                    header={
                      <Header
                        variant="h2"
                        actions={
                          <SpaceBetween direction="horizontal" size="xs" alignItems="center">
                            <Badge>{result.engine}</Badge>
                            <Box variant="small">{result.durationMs} ms</Box>
                            {result.ok ? (
                              <StatusIndicator type="success">HTTP {result.httpStatus ?? 200}</StatusIndicator>
                            ) : result.notImplemented ? (
                              <StatusIndicator type="warning">501 NotImplemented</StatusIndicator>
                            ) : (
                              <StatusIndicator type="error">{result.errorCode || "Error"}</StatusIndicator>
                            )}
                          </SpaceBetween>
                        }
                      >
                        Response
                      </Header>
                    }
                  >
                    <SpaceBetween size="m">
                      {result.notImplemented && (
                        <Alert type="warning" header="Not supported by aws-emulator yet">
                          The emulator returned HTTP 501 NotImplemented for{" "}
                          <b>
                            {service}.{operation}
                          </b>
                          . {result.errorMessage}
                        </Alert>
                      )}
                      {!result.ok && !result.notImplemented && (
                        <Alert type="error" header={result.errorCode || "Operation failed"}>
                          {result.errorMessage}
                        </Alert>
                      )}
                      {result.ok && (
                        <Box variant="code">
                          <pre style={{ margin: 0, maxHeight: 420, overflow: "auto", whiteSpace: "pre-wrap", fontSize: 12 }}>
                            {JSON.stringify(result.output ?? {}, null, 2)}
                          </pre>
                        </Box>
                      )}
                    </SpaceBetween>
                  </Container>
                )}

                {snippets && (
                  <Container header={<Header variant="h2">Equivalent CLI &amp; SDK code</Header>}>
                    <Tabs
                      tabs={[
                        {
                          id: "cli",
                          label: "AWS CLI",
                          content: (
                            <SpaceBetween size="xs">
                              <CopyToClipboard
                                copyButtonText="Copy CLI"
                                copySuccessText="Copied"
                                copyErrorText="Failed"
                                textToCopy={snippets.cli}
                              />
                              <Box variant="code">
                                <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{snippets.cli}</pre>
                              </Box>
                            </SpaceBetween>
                          ),
                        },
                        {
                          id: "js",
                          label: "JavaScript (SDK v3)",
                          content: (
                            <SpaceBetween size="xs">
                              <CopyToClipboard
                                copyButtonText="Copy JS"
                                copySuccessText="Copied"
                                copyErrorText="Failed"
                                textToCopy={snippets.javascript}
                              />
                              <Box variant="code">
                                <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{snippets.javascript}</pre>
                              </Box>
                            </SpaceBetween>
                          ),
                        },
                        {
                          id: "py",
                          label: "Python (boto3)",
                          content: (
                            <SpaceBetween size="xs">
                              <CopyToClipboard
                                copyButtonText="Copy Python"
                                copySuccessText="Copied"
                                copyErrorText="Failed"
                                textToCopy={snippets.python}
                              />
                              <Box variant="code">
                                <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>{snippets.python}</pre>
                              </Box>
                            </SpaceBetween>
                          ),
                        },
                      ]}
                    />
                  </Container>
                )}
              </SpaceBetween>
            ),
          },
          {
            id: "matrix",
            label: `Support matrix (${catalog?.curatedConsoles.length ?? 0} curated consoles)`,
            content: (
              <SpaceBetween size="l">
                <Table
                  {...collectionProps}
                  items={matrixItems}
                  header={
                    <Header
                      variant="h2"
                      counter={`(${catalog?.curatedConsoles.length ?? 0})`}
                      description="Curated Cloudscape consoles in Port9297 with direct links and key capabilities."
                    >
                      Curated service consoles
                    </Header>
                  }
                  filter={
                    <TextFilter
                      {...filterProps}
                      filteringPlaceholder="Filter curated consoles"
                      countText={`${filteredItemsCount} ${filteredItemsCount === 1 ? "match" : "matches"}`}
                    />
                  }
                  columnDefinitions={[
                    { id: "category", header: "Category", cell: (c) => c.category },
                    {
                      id: "service",
                      header: "Service",
                      cell: (c) => <ConsoleLink href={c.href}>{c.name}</ConsoleLink>,
                    },
                    { id: "highlights", header: "Supported workflows", cell: (c) => c.highlights },
                  ]}
                />

                <Table
                  items={catalog?.notImplementedCalls ?? []}
                  header={
                    <Header
                      variant="h2"
                      counter={`(${catalog?.notImplementedCalls.length ?? 0})`}
                      description="Operations that returned HTTP 501 NotImplemented from aws-emulator during this session."
                    >
                      Observed 501 NotImplemented operations
                    </Header>
                  }
                  empty={
                    <Box textAlign="center" color="inherit" padding="m">
                      No 501 NotImplemented responses recorded in this session yet.
                    </Box>
                  }
                  columnDefinitions={[
                    { id: "svc", header: "Service", cell: (x) => x.service },
                    { id: "op", header: "Operation", cell: (x) => <b>{x.operation}</b> },
                    { id: "time", header: "Recorded", cell: (x) => formatDate(x.time) },
                  ]}
                />
              </SpaceBetween>
            ),
          },
        ]}
      />
    </ContentLayout>
  );
}

export default function ApiConsolePage() {
  return (
    <Suspense fallback={<StatusIndicator type="loading">Loading Generic API Console</StatusIndicator>}>
      <ApiConsoleView />
    </Suspense>
  );
}
