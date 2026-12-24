"use client";

import { Suspense, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FileUpload from "@cloudscape-design/components/file-upload";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Table from "@cloudscape-design/components/table";
import Tabs from "@cloudscape-design/components/tabs";
import TextFilter from "@cloudscape-design/components/text-filter";
import ConfirmModal from "@/components/ConfirmModal";
import { useApi, useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { baseName, fileType, formatBytes, formatDate } from "@/lib/format";
import { folderNameError } from "@/lib/validation";

interface Listing {
  folders: string[];
  objects: { key: string; size: number; lastModified?: string; storageClass?: string }[];
  nextToken?: string;
}

type Row = { kind: "folder"; key: string } | ({ kind: "object" } & Listing["objects"][number]);

export default function BucketPage() {
  return (
    <Suspense>
      <BucketDetails />
    </Suspense>
  );
}

function objectHref(bucket: string, key: string) {
  return `/s3/buckets/${bucket}/object?key=${encodeURIComponent(key)}`;
}

function folderHref(bucket: string, prefix: string) {
  return prefix ? `/s3/buckets/${bucket}?prefix=${encodeURIComponent(prefix)}` : `/s3/buckets/${bucket}`;
}

function BucketDetails() {
  const { bucket } = useParams<{ bucket: string }>();
  const prefix = useSearchParams().get("prefix") ?? "";
  const { region } = useInstance();

  // S3 > Buckets > bucket > folder > subfolder
  const parts = prefix.split("/").filter(Boolean);
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "Buckets", href: "/s3" },
    { text: bucket, href: folderHref(bucket, "") },
    ...parts.map((part, i) => ({ text: part, href: folderHref(bucket, `${parts.slice(0, i + 1).join("/")}/`) })),
  ]);

  return (
    <SpaceBetween size="m">
      <Header variant="h1">{parts.length ? `${parts.at(-1)}/` : bucket}</Header>
      <Tabs
        tabs={[
          { id: "objects", label: "Objects", content: <ObjectsTab bucket={bucket} prefix={prefix} /> },
          {
            id: "properties",
            label: "Properties",
            content: (
              <Container header={<Header variant="h2">Bucket overview</Header>}>
                <ColumnLayout columns={3} variant="text-grid">
                  <div>
                    <Box variant="awsui-key-label">Name</Box>
                    {bucket}
                  </div>
                  <div>
                    <Box variant="awsui-key-label">Amazon Resource Name (ARN)</Box>
                    <CopyToClipboard variant="inline" textToCopy={`arn:aws:s3:::${bucket}`} copySuccessText="ARN copied" copyErrorText="Couldn't copy" />
                  </div>
                  <div>
                    <Box variant="awsui-key-label">Region shown</Box>
                    {region}
                  </div>
                </ColumnLayout>
              </Container>
            ),
          },
        ]}
      />
    </SpaceBetween>
  );
}

function ObjectsTab({ bucket, prefix }: { bucket: string; prefix: string }) {
  const router = useRouter();
  const run = useAction();
  const { port, region } = useInstance();
  const [extraPages, setExtraPages] = useState<Listing[]>([]);
  const [selected, setSelected] = useState<Row[]>([]);
  const [filter, setFilter] = useState("");
  const [dialog, setDialog] = useState<"upload" | "folder" | "delete" | null>(null);

  const path = `/api/s3/buckets/${bucket}/objects?prefix=${encodeURIComponent(prefix)}`;
  const { data, isLoading, mutate, error } = useApi<Listing>(path);

  const rows: Row[] = useMemo(() => {
    const pages = data ? [data, ...extraPages] : [];
    const all: Row[] = [
      ...pages.flatMap((p) => p.folders.map((key) => ({ kind: "folder" as const, key }))),
      ...pages.flatMap((p) => p.objects.map((o) => ({ kind: "object" as const, ...o }))),
    ];
    const needle = filter.toLowerCase();
    return needle ? all.filter((r) => baseName(r.key).toLowerCase().includes(needle)) : all;
  }, [data, extraPages, filter]);
  const nextToken = (extraPages.at(-1) ?? data)?.nextToken;

  const refresh = async () => {
    setExtraPages([]);
    setSelected([]);
    await mutate();
  };

  const go = (href: string) => (e: CustomEvent) => {
    e.preventDefault();
    setSelected([]);
    setExtraPages([]);
    router.push(href);
  };

  const singleObject = selected.length === 1 && selected[0].kind === "object" ? selected[0] : null;

  return (
    <>
      <Table
        loading={isLoading}
        loadingText="Loading objects"
        items={rows}
        trackBy="key"
        selectionType="multi"
        selectedItems={selected}
        onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
        header={
          <Header
            counter={data ? `(${rows.length}${nextToken ? "+" : ""})` : undefined}
            description="Objects are the files stored in S3. Folders group objects that share a name prefix."
            actions={
              <SpaceBetween direction="horizontal" size="xs">
                <Button iconName="refresh" ariaLabel="Refresh" onClick={refresh} />
                <Button
                  disabled={!singleObject}
                  href={
                    singleObject && port
                      ? `/api/s3/buckets/${bucket}/download?key=${encodeURIComponent(singleObject.key)}&port=${port}&region=${region}`
                      : undefined
                  }
                  iconName="download"
                >
                  Download
                </Button>
                <Button disabled={selected.length === 0} onClick={() => setDialog("delete")}>
                  Delete
                </Button>
                <Button onClick={() => setDialog("folder")}>Create folder</Button>
                <Button variant="primary" iconName="upload" onClick={() => setDialog("upload")}>
                  Upload
                </Button>
              </SpaceBetween>
            }
          >
            Objects
          </Header>
        }
        filter={
          <TextFilter
            filteringText={filter}
            onChange={({ detail }) => setFilter(detail.filteringText)}
            filteringPlaceholder="Find objects by name"
          />
        }
        footer={
          nextToken ? (
            <Box textAlign="center">
              <Button
                onClick={async () => {
                  const page = await run(() =>
                    api<Listing>(`${path}&token=${encodeURIComponent(nextToken)}`),
                  );
                  if (page.ok) setExtraPages((p) => [...p, page.value]);
                }}
              >
                Load more
              </Button>
            </Box>
          ) : undefined
        }
        columnDefinitions={[
          {
            id: "name",
            header: "Name",
            cell: (r) =>
              r.kind === "folder" ? (
                <Link href={folderHref(bucket, r.key)} onFollow={go(folderHref(bucket, r.key))}>
                  {baseName(r.key)}
                </Link>
              ) : (
                <Link href={objectHref(bucket, r.key)} onFollow={go(objectHref(bucket, r.key))}>
                  {baseName(r.key)}
                </Link>
              ),
          },
          { id: "type", header: "Type", cell: (r) => (r.kind === "folder" ? "Folder" : fileType(r.key)) },
          { id: "modified", header: "Last modified", cell: (r) => (r.kind === "object" ? formatDate(r.lastModified) : "-") },
          { id: "size", header: "Size", cell: (r) => (r.kind === "object" ? formatBytes(r.size) : "-") },
          { id: "class", header: "Storage class", cell: (r) => (r.kind === "object" ? (r.storageClass ?? "Standard") : "-") },
        ]}
        empty={
          error ? (
            <Box textAlign="center" color="text-status-error">
              {error.message}
            </Box>
          ) : (
            <Box textAlign="center" color="inherit">
              <SpaceBetween size="xs">
                <b>No objects</b>
                <Box variant="p" color="inherit">
                  {prefix ? "This folder is empty." : "This bucket is empty."} Upload files to get started.
                </Box>
                <Button onClick={() => setDialog("upload")}>Upload</Button>
              </SpaceBetween>
            </Box>
          )
        }
      />

      <UploadModal
        visible={dialog === "upload"}
        bucket={bucket}
        prefix={prefix}
        onDismiss={() => setDialog(null)}
        onDone={async () => {
          setDialog(null);
          await refresh();
        }}
      />

      <CreateFolderModal
        visible={dialog === "folder"}
        bucket={bucket}
        prefix={prefix}
        onDismiss={() => setDialog(null)}
        onDone={async () => {
          setDialog(null);
          await refresh();
        }}
      />

      <ConfirmModal
        visible={dialog === "delete"}
        title="Delete objects"
        confirmLabel="Delete objects"
        confirmPhrase="permanently delete"
        warning="Deleting objects can't be undone. Deleting a folder deletes everything in it."
        onDismiss={() => setDialog(null)}
        onConfirm={async () => {
          const keys = selected.filter((r) => r.kind === "object").map((r) => r.key);
          const prefixes = selected.filter((r) => r.kind === "folder").map((r) => r.key);
          await run(
            () =>
              api<{ deleted: number; errors: unknown[] }>(`/api/s3/buckets/${bucket}/objects`, {
                method: "DELETE",
                body: JSON.stringify({ keys, prefixes }),
              }),
            (r) => `Deleted ${r.deleted} object${r.deleted === 1 ? "" : "s"}.`,
          );
          setDialog(null);
          await refresh();
        }}
      >
        <Box>
          {selected.length} selected: {selected.slice(0, 5).map((r) => baseName(r.key)).join(", ")}
          {selected.length > 5 ? ", …" : ""}
        </Box>
      </ConfirmModal>
    </>
  );
}

function UploadModal(props: {
  visible: boolean;
  bucket: string;
  prefix: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const run = useAction();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  async function upload() {
    setBusy(true);
    const form = new FormData();
    form.set("prefix", props.prefix);
    for (const file of files) form.append("file", file);
    const result = await run(
      () => api<{ uploaded: string[] }>(`/api/s3/buckets/${props.bucket}/objects`, { method: "POST", body: form }),
      (r) => `Uploaded ${r.uploaded.length} file${r.uploaded.length === 1 ? "" : "s"}.`,
      { inlineError: true },
    );
    setBusy(false);
    if (result.ok) {
      setFiles([]);
      setError(null);
      props.onDone();
    } else setError(result.error);
  }

  return (
    <Modal
      visible={props.visible}
      onDismiss={props.onDismiss}
      header="Upload"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={files.length === 0} loading={busy} onClick={upload}>
              Upload
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <ActionErrorAlert error={error} />
        <FormField
          label="Files"
          description={`Files are uploaded to s3://${props.bucket}/${props.prefix}`}
        >
          <FileUpload
            multiple
            value={files}
            onChange={({ detail }) => setFiles(detail.value)}
            showFileSize
            showFileLastModified
            i18nStrings={{
              uploadButtonText: (multiple) => (multiple ? "Choose files" : "Choose file"),
              dropzoneText: (multiple) => (multiple ? "Drop files to upload" : "Drop file to upload"),
              removeFileAriaLabel: (i) => `Remove file ${i + 1}`,
              limitShowFewer: "Show fewer files",
              limitShowMore: "Show more files",
              errorIconAriaLabel: "Error",
              warningIconAriaLabel: "Warning",
            }}
          />
        </FormField>
      </SpaceBetween>
    </Modal>
  );
}

function CreateFolderModal(props: {
  visible: boolean;
  bucket: string;
  prefix: string;
  onDismiss: () => void;
  onDone: () => void;
}) {
  const run = useAction();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ActionError | null>(null);
  const error = name ? folderNameError(name) : null;

  async function create() {
    if (!name || error) return;
    setBusy(true);
    const result = await run(
      () =>
        api(`/api/s3/buckets/${props.bucket}/folders`, {
          method: "POST",
          body: JSON.stringify({ prefix: props.prefix, name }),
        }),
      `Created folder "${name}/".`,
      { inlineError: true },
    );
    setBusy(false);
    if (result.ok) {
      setName("");
      setFailure(null);
      props.onDone();
    } else setFailure(result.error);
  }

  return (
    <Modal
      visible={props.visible}
      onDismiss={props.onDismiss}
      header="Create folder"
      footer={
        <Box float="right">
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={props.onDismiss}>
              Cancel
            </Button>
            <Button variant="primary" disabled={!name || !!error} loading={busy} onClick={create}>
              Create folder
            </Button>
          </SpaceBetween>
        </Box>
      }
    >
      <SpaceBetween size="m">
        <FormField
          label="Folder name"
          description="S3 has no real folders: this creates an empty object whose name ends with a slash."
          errorText={error ?? undefined}
        >
          <Input value={name} onChange={({ detail }) => setName(detail.value)} placeholder="photos" autoFocus />
        </FormField>
        <ActionErrorAlert error={failure} />
      </SpaceBetween>
    </Modal>
  );
}
