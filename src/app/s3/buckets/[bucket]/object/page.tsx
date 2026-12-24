"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useBreadcrumbs } from "@/components/PageChrome";
import { baseName, formatBytes, formatDate } from "@/lib/format";

interface ObjectInfo {
  key: string;
  size: number;
  contentType?: string;
  lastModified?: string;
  etag?: string;
  storageClass: string;
  serverSideEncryption?: string;
  versionId?: string;
  metadata: Record<string, string>;
}

export default function ObjectPage() {
  return (
    <Suspense>
      <ObjectDetails />
    </Suspense>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <Box variant="awsui-key-label">{label}</Box>
      <div>{children}</div>
    </div>
  );
}

function ObjectDetails() {
  const { bucket } = useParams<{ bucket: string }>();
  const key = useSearchParams().get("key") ?? "";
  const { port, region } = useInstance();
  const { data, error, isLoading } = useApi<ObjectInfo>(
    key ? `/api/s3/buckets/${bucket}/object?key=${encodeURIComponent(key)}` : null,
  );

  const parts = key.split("/");
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "Buckets", href: "/s3" },
    { text: bucket, href: `/s3/buckets/${bucket}` },
    ...parts.slice(0, -1).map((part, i) => ({
      text: part,
      href: `/s3/buckets/${bucket}?prefix=${encodeURIComponent(`${parts.slice(0, i + 1).join("/")}/`)}`,
    })),
    { text: parts.at(-1) ?? key, href: "#" },
  ]);

  const s3Uri = `s3://${bucket}/${key}`;
  const downloadHref = port
    ? `/api/s3/buckets/${bucket}/download?key=${encodeURIComponent(key)}&port=${port}&region=${region}`
    : undefined;

  return (
    <ContentLayout
      header={
        <Header
          variant="h1"
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <CopyToClipboard variant="button" textToCopy={s3Uri} copyButtonText="Copy S3 URI" copySuccessText="S3 URI copied" copyErrorText="Couldn't copy" />
              <Button iconName="download" href={downloadHref} disabled={!data}>
                Download
              </Button>
            </SpaceBetween>
          }
        >
          {baseName(key)}
        </Header>
      }
    >
      {isLoading ? (
        <StatusIndicator type="loading">Loading object</StatusIndicator>
      ) : error ? (
        <StatusIndicator type="error">{error.message}</StatusIndicator>
      ) : data ? (
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Object overview</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <SpaceBetween size="l">
                <Field label="Key">{data.key}</Field>
                <Field label="Size">{formatBytes(data.size)}</Field>
                <Field label="Type">{data.contentType ?? "-"}</Field>
              </SpaceBetween>
              <SpaceBetween size="l">
                <Field label="Last modified">{formatDate(data.lastModified)}</Field>
                <Field label="Entity tag (ETag)">{data.etag ?? "-"}</Field>
                <Field label="Storage class">{data.storageClass}</Field>
              </SpaceBetween>
              <SpaceBetween size="l">
                <Field label="S3 URI">
                  <CopyToClipboard variant="inline" textToCopy={s3Uri} copySuccessText="S3 URI copied" copyErrorText="Couldn't copy" />
                </Field>
                <Field label="Amazon Resource Name (ARN)">
                  <CopyToClipboard variant="inline" textToCopy={`arn:aws:s3:::${bucket}/${key}`} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
                </Field>
                <Field label="Server-side encryption">{data.serverSideEncryption ?? "None"}</Field>
              </SpaceBetween>
            </ColumnLayout>
          </Container>
          <Table
            header={<Header variant="h2" description="User-defined metadata stored with the object.">Metadata</Header>}
            items={Object.entries(data.metadata).map(([k, v]) => ({ k, v }))}
            columnDefinitions={[
              { id: "k", header: "Key", cell: (m) => `x-amz-meta-${m.k}` },
              { id: "v", header: "Value", cell: (m) => m.v },
            ]}
            empty={<Box textAlign="center" color="inherit">No user-defined metadata.</Box>}
          />
        </SpaceBetween>
      ) : null}
    </ContentLayout>
  );
}
