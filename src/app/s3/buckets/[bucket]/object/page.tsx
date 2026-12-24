"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import { ConsoleLink } from "@/components/ConsoleLink";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { useBreadcrumbs, usePageChrome } from "@/components/PageChrome";
import { Field, storeSelection, useVersioning } from "@/components/s3";
import type { BucketPermissions } from "@/components/s3-bucket";
import { PresignModal } from "@/components/s3-object";
import { downloadHref } from "@/components/s3-objects";
import { baseName, formatBytes, formatDate } from "@/lib/format";
import { regionName } from "@/lib/regions";
import { bucketArn, CHECKSUM_LABELS, objectHref, objectUrl, OWNERSHIP_LABELS, pathCrumbs, s3Uri, storageClassLabel, type ChecksumFunction, type MetadataEntry, type TagPair } from "@/lib/s3";

export interface ObjectDetails {
  key: string;
  size: number;
  contentType?: string;
  lastModified?: string;
  etag?: string;
  storageClass: string;
  encryption: { type?: string; kmsKeyId?: string; bucketKey: boolean };
  versionId?: string;
  checksum: { type: string; value: string } | null;
  metadata: MetadataEntry[];
  tags: TagPair[];
  retention: { mode?: string; until?: string } | null;
  legalHold: boolean;
}

interface Version {
  versionId: string;
  lastModified?: string;
  size: number;
  storageClass?: string;
  isLatest: boolean;
  deleteMarker: boolean;
}

const ENCRYPTION_SHORT: Record<string, string> = {
  AES256: "Server-side encryption with Amazon S3 managed keys (SSE-S3)",
  "aws:kms": "Server-side encryption with AWS Key Management Service keys (SSE-KMS)",
  "aws:kms:dsse": "Dual-layer server-side encryption with AWS Key Management Service keys (DSSE-KMS)",
};

export default function ObjectPage() {
  return (
    <Suspense>
      <ObjectView />
    </Suspense>
  );
}

function ObjectView() {
  const { bucket } = useParams<{ bucket: string }>();
  const params = useSearchParams();
  const key = params.get("key") ?? "";
  const versionId = params.get("versionId") ?? undefined;
  const router = useRouter();
  const { flash } = usePageChrome();
  const { port, region } = useInstance();
  const { versioning, objectLock } = useVersioning(bucket);
  const q = `key=${encodeURIComponent(key)}${versionId ? `&versionId=${encodeURIComponent(versionId)}` : ""}`;
  const { data, error, isLoading } = useApi<ObjectDetails>(key ? `/api/s3/buckets/${bucket}/object?${q}` : null);
  const [presigning, setPresigning] = useState(false);
  useBreadcrumbs([...pathCrumbs(bucket, key), { text: baseName(key), href: objectHref(bucket, key, versionId) }]);

  const prefix = key.slice(0, key.lastIndexOf("/") + 1);
  const select = (page: string) => {
    storeSelection({ bucket, prefix, keys: versionId ? [] : [key], prefixes: [], versions: versionId ? [{ key, versionId }] : [] });
    router.push(`/s3/buckets/${bucket}/${page}`);
  };
  const edit = (page: string) => router.push(`/s3/buckets/${bucket}/object/${page}?${q}`);
  const copy = async (text: string, what: string) => {
    await navigator.clipboard.writeText(text);
    flash({ type: "success", content: `Copied ${what}.` });
  };
  const old = Boolean(versionId && data && data.versionId === versionId && versioning !== "Unversioned");

  return (
    <SpaceBetween size="l">
      <Header
        variant="h1"
        description={versionId ? `Version ID: ${versionId}` : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button iconName="copy" onClick={() => copy(s3Uri(bucket, key), "S3 URI")}>
              Copy S3 URI
            </Button>
            <Button iconName="download" href={downloadHref(port, region, bucket, key, { versionId })} disabled={!data}>
              Download
            </Button>
            <Button iconName="external" target="_blank" href={downloadHref(port, region, bucket, key, { versionId, inline: true })} disabled={!data}>
              Open
            </Button>
            <ButtonDropdown
              disabled={!data}
              items={[
                { id: "presign", text: "Share with a presigned URL" },
                { id: "copy", text: "Copy", disabled: !!versionId },
                { id: "move", text: "Move", disabled: !!versionId },
                { id: "rename", text: "Rename object", disabled: !!versionId },
                { id: "storage", text: "Edit storage class", disabled: !!versionId },
                { id: "encryption", text: "Edit server-side encryption", disabled: !!versionId },
                { id: "metadata", text: "Edit metadata", disabled: !!versionId },
                { id: "tags", text: "Edit tags" },
                { id: "delete", text: "Delete" },
              ]}
              onItemClick={({ detail }) => {
                const id = detail.id;
                if (id === "presign") setPresigning(true);
                else if (id === "copy" || id === "move") select(`copy?mode=${id}`);
                else if (id === "rename") select("rename");
                else if (id === "delete") select("delete-objects");
                else edit({ storage: "edit-storage-class", encryption: "edit-encryption", metadata: "edit-metadata", tags: "edit-tags" }[id]!);
              }}
            >
              Object actions
            </ButtonDropdown>
          </SpaceBetween>
        }
      >
        {baseName(key)}
      </Header>
      {isLoading ? (
        <StatusIndicator type="loading">Loading object</StatusIndicator>
      ) : error || !data ? (
        <StatusIndicator type="error">{error?.message ?? "Object not found."}</StatusIndicator>
      ) : (
        <Tabs
          tabs={[
            {
              id: "properties",
              label: "Properties",
              content: (
                <SpaceBetween size="l">
                  <Container header={<Header variant="h2">Object overview</Header>}>
                    <ColumnLayout columns={3} variant="text-grid">
                      <SpaceBetween size="l">
                        <Field label="Owner">Your AWS account</Field>
                        <Field label="AWS Region">{`${regionName(region)} ${region}`}</Field>
                        <Field label="Last modified">{formatDate(data.lastModified)}</Field>
                        <Field label="Size">{formatBytes(data.size)}</Field>
                        <Field label="Type">{data.contentType ?? "-"}</Field>
                        <Field label="Key">
                          <CopyToClipboard variant="inline" textToCopy={key} copySuccessText="Key copied" copyErrorText="Couldn't copy" />
                        </Field>
                      </SpaceBetween>
                      <SpaceBetween size="l">
                        <Field label="S3 URI">
                          <CopyToClipboard variant="inline" textToCopy={s3Uri(bucket, key)} copySuccessText="S3 URI copied" copyErrorText="Couldn't copy" />
                        </Field>
                        <Field label="Amazon Resource Name (ARN)">
                          <CopyToClipboard variant="inline" textToCopy={`${bucketArn(bucket)}/${key}`} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
                        </Field>
                        <Field label="Entity tag (Etag)">{data.etag?.replaceAll('"', "") ?? "-"}</Field>
                        <Field label="Object URL">
                          <CopyToClipboard variant="inline" textToCopy={objectUrl(port, bucket, key)} copySuccessText="URL copied" copyErrorText="Couldn't copy" />
                        </Field>
                      </SpaceBetween>
                      <SpaceBetween size="l">
                        <Field label="Version ID">{data.versionId ?? "null"}</Field>
                        {old && <Field label="Version">This isn&apos;t the current version.</Field>}
                      </SpaceBetween>
                    </ColumnLayout>
                  </Container>
                  <Container
                    header={
                      <Header variant="h2" description="Amazon S3 offers a range of storage classes designed for different use cases." actions={<Button disabled={!!versionId} onClick={() => edit("edit-storage-class")}>Edit</Button>}>
                        Storage class
                      </Header>
                    }
                  >
                    <Field label="Storage class">{storageClassLabel(data.storageClass)}</Field>
                  </Container>
                  <Container
                    header={
                      <Header variant="h2" description="Server-side encryption protects data at rest." actions={<Button disabled={!!versionId} onClick={() => edit("edit-encryption")}>Edit</Button>}>
                        Server-side encryption settings
                      </Header>
                    }
                  >
                    <ColumnLayout columns={3} variant="text-grid">
                      <Field label="Encryption type">{data.encryption.type ? (ENCRYPTION_SHORT[data.encryption.type] ?? data.encryption.type) : "None"}</Field>
                      {data.encryption.kmsKeyId && <Field label="Encryption key ARN">{data.encryption.kmsKeyId}</Field>}
                      {data.encryption.type === "aws:kms" && <Field label="Bucket Key">{data.encryption.bucketKey ? "Enabled" : "Disabled"}</Field>}
                    </ColumnLayout>
                  </Container>
                  <Container header={<Header variant="h2" description="Checksum functions are used for additional data integrity verification of new objects.">Additional checksums</Header>}>
                    {data.checksum ? (
                      <ColumnLayout columns={2} variant="text-grid">
                        <Field label="Checksum function">{CHECKSUM_LABELS[data.checksum.type as ChecksumFunction] ?? data.checksum.type}</Field>
                        <Field label="Checksum value">
                          <Box variant="code">{data.checksum.value}</Box>
                        </Field>
                      </ColumnLayout>
                    ) : (
                      <Field label="Checksums">Off</Field>
                    )}
                  </Container>
                  <Table
                    items={data.tags}
                    header={
                      <Header counter={`(${data.tags.length})`} description="You can use object tags to analyze, manage, and specify permissions for objects." actions={<Button onClick={() => edit("edit-tags")}>Edit</Button>}>
                        Tags
                      </Header>
                    }
                    columnDefinitions={[
                      { id: "key", header: "Key", cell: (t) => t.key },
                      { id: "value", header: "Value", cell: (t) => t.value || "-" },
                    ]}
                    empty={<Box textAlign="center" color="inherit">No tags associated with this resource.</Box>}
                  />
                  <Table
                    items={data.metadata}
                    header={
                      <Header counter={`(${data.metadata.length})`} description="Metadata is optional information provided as a name-value pair." actions={<Button disabled={!!versionId} onClick={() => edit("edit-metadata")}>Edit</Button>}>
                        Metadata
                      </Header>
                    }
                    columnDefinitions={[
                      { id: "type", header: "Type", cell: (m) => m.type },
                      { id: "key", header: "Key", cell: (m) => (m.type === "User defined" ? `x-amz-meta-${m.key}` : m.key) },
                      { id: "value", header: "Value", cell: (m) => m.value },
                    ]}
                    empty={<Box textAlign="center" color="inherit">No metadata associated with this resource.</Box>}
                  />
                  {objectLock && (
                    <Container
                      header={
                        <Header variant="h2" description="Prevent this object from being deleted or overwritten for a fixed amount of time or indefinitely." actions={<Button onClick={() => edit("edit-object-lock")}>Edit</Button>}>
                          Object Lock legal hold and retention
                        </Header>
                      }
                    >
                      <ColumnLayout columns={3} variant="text-grid">
                        <Field label="Legal hold">{data.legalHold ? "Enabled" : "Disabled"}</Field>
                        <Field label="Retention mode">{data.retention?.mode ? (data.retention.mode === "GOVERNANCE" ? "Governance mode" : "Compliance mode") : "Disabled"}</Field>
                        {data.retention?.until && <Field label="Retain until date">{formatDate(data.retention.until)}</Field>}
                      </ColumnLayout>
                    </Container>
                  )}
                </SpaceBetween>
              ),
            },
            { id: "permissions", label: "Permissions", content: <ObjectPermissions bucket={bucket} /> },
            ...(versioning && versioning !== "Unversioned"
              ? [{ id: "versions", label: "Versions", content: <ObjectVersions bucket={bucket} objectKey={key} current={versionId} /> }]
              : []),
          ]}
        />
      )}
      {presigning && <PresignModal bucket={bucket} objectKey={key} versionId={versionId} onDismiss={() => setPresigning(false)} />}
    </SpaceBetween>
  );
}

function ObjectPermissions({ bucket }: { bucket: string }) {
  const { data } = useApi<BucketPermissions>(`/api/s3/buckets/${bucket}/settings?tab=permissions`);
  if (!data) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const enforced = data.ownership === "BucketOwnerEnforced";
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Permissions overview</Header>}>
        <ColumnLayout columns={2} variant="text-grid">
          <Field label="Object Ownership">{OWNERSHIP_LABELS[data.ownership]}</Field>
          <Field label="Access">{Object.values(data.publicAccess).every(Boolean) ? "Not public" : "Can be public"}</Field>
        </ColumnLayout>
      </Container>
      <Container
        header={
          <Header
            variant="h2"
            description={
              enforced
                ? "This bucket has the bucket owner enforced setting applied for Object Ownership. When bucket owner enforced is applied, use bucket policies to control access."
                : "Grant basic read/write permissions to other AWS accounts."
            }
          >
            Access control list (ACL)
          </Header>
        }
      >
        <Box color="text-body-secondary">
          {enforced
            ? "ACLs are disabled for this bucket. The bucket owner has full control of this object."
            : "Object ACLs are shown in AWS Emulator as read-only: the bucket owner has full control."}
        </Box>
      </Container>
    </SpaceBetween>
  );
}

function ObjectVersions({ bucket, objectKey, current }: { bucket: string; objectKey: string; current?: string }) {
  const router = useRouter();
  const { data, isLoading, mutate } = useApi<{ versions: Version[] }>(`/api/s3/buckets/${bucket}/object/versions?key=${encodeURIComponent(objectKey)}`);
  const [selected, setSelected] = useState<Version[]>([]);
  const prefix = objectKey.slice(0, objectKey.lastIndexOf("/") + 1);
  return (
    <Table
      loading={isLoading}
      items={data?.versions ?? []}
      trackBy="versionId"
      selectionType="multi"
      selectedItems={selected}
      onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
      header={
        <Header
          counter={data ? `(${data.versions.length})` : undefined}
          description="You can use versions to restore or download earlier copies of this object."
          actions={
            <SpaceBetween direction="horizontal" size="xs">
              <Button iconName="refresh" ariaLabel="Refresh" onClick={() => mutate()} />
              <Button
                disabled={selected.length === 0}
                onClick={() => {
                  storeSelection({ bucket, prefix, keys: [], prefixes: [], versions: selected.map((v) => ({ key: objectKey, versionId: v.versionId })) });
                  router.push(`/s3/buckets/${bucket}/delete-objects`);
                }}
              >
                Delete
              </Button>
            </SpaceBetween>
          }
        >
          Versions
        </Header>
      }
      columnDefinitions={[
        {
          id: "version",
          header: "Version ID",
          cell: (v) =>
            v.deleteMarker ? (
              v.versionId
            ) : (
              <ConsoleLink href={objectHref(bucket, objectKey, v.versionId)}>{`${v.versionId}${v.versionId === current ? " (shown)" : ""}`}</ConsoleLink>
            ),
        },
        { id: "type", header: "Type", cell: (v) => (v.deleteMarker ? "Delete marker" : v.isLatest ? "Current version" : "Previous version") },
        { id: "modified", header: "Last modified", cell: (v) => formatDate(v.lastModified) },
        { id: "size", header: "Size", cell: (v) => (v.deleteMarker ? "-" : formatBytes(v.size)) },
        { id: "class", header: "Storage class", cell: (v) => (v.deleteMarker ? "-" : storageClassLabel(v.storageClass)) },
      ]}
    />
  );
}
