"use client";

import { Suspense, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import ExpandableSection from "@cloudscape-design/components/expandable-section";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import {
  ChecksumPicker,
  EncryptionPicker,
  encryptionSetting,
  Field,
  MetadataEditor,
  S3TagsEditor,
  StorageClassPicker,
  useVersioning,
  type EncryptionChoice,
} from "@/components/s3";
import { api } from "@/lib/api";
import { fileType, formatBytes } from "@/lib/format";
import { folderHref, metadataError, pathCrumbs, s3TagsError, s3Uri, type ChecksumFunction, type MetadataEntry, type TagPair } from "@/lib/s3";

interface Item {
  file: File;
  /** Path inside an added folder, or the file name. */
  path: string;
}

interface Result {
  key: string;
  ok: boolean;
  size: number;
  error?: string;
}

export default function UploadPage() {
  return (
    <Suspense>
      <Upload />
    </Suspense>
  );
}

function Upload() {
  const { bucket } = useParams<{ bucket: string }>();
  const prefix = useSearchParams().get("prefix") ?? "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: "Upload", href: `/s3/buckets/${bucket}/upload` }]);
  const router = useRouter();
  const run = useAction();
  const { versioning } = useVersioning(bucket);
  const fileInput = useRef<HTMLInputElement>(null);
  const folderInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState<Item[]>([]);
  const [storageClass, setStorageClass] = useState("STANDARD");
  const [encryption, setEncryption] = useState<EncryptionChoice>({ mode: "bucket" });
  const [checksum, setChecksum] = useState<ChecksumFunction | null>(null);
  const [tags, setTags] = useState<TagPair[]>([]);
  const [metadata, setMetadata] = useState<MetadataEntry[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [results, setResults] = useState<Result[] | null>(null);
  const destination = s3Uri(bucket, prefix);
  const problem = s3TagsError(tags, 10) ?? metadataError(metadata);

  const add = (files: FileList | null, folder: boolean) => {
    if (!files) return;
    const added = [...files].map((file) => ({ file, path: folder && file.webkitRelativePath ? file.webkitRelativePath : file.name }));
    setItems((current) => [...current.filter((c) => !added.some((a) => a.path === c.path)), ...added]);
  };

  if (results) {
    const ok = results.filter((r) => r.ok);
    const failed = results.filter((r) => !r.ok);
    return (
      <ContentLayout header={<Header variant="h1">Upload: status</Header>}>
        <SpaceBetween size="l">
          <Alert type={failed.length ? "error" : "success"} header={failed.length ? "Upload failed" : "Upload succeeded"}>
            {failed.length ? `${failed.length} files couldn't be uploaded.` : "View details below."}
          </Alert>
          <Container header={<Header variant="h2">Summary</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Destination">{destination}</Field>
              <Field label="Succeeded">
                <StatusIndicator>{`${ok.length} files, ${formatBytes(ok.reduce((n, r) => n + r.size, 0))}`}</StatusIndicator>
              </Field>
              <Field label="Failed">
                <StatusIndicator type={failed.length ? "error" : "success"}>{`${failed.length} files`}</StatusIndicator>
              </Field>
            </ColumnLayout>
          </Container>
          <Table
            items={results}
            header={<Header counter={`(${results.length})`}>Files and folders</Header>}
            columnDefinitions={[
              { id: "name", header: "Name", cell: (r) => r.key.slice(prefix.length) },
              { id: "type", header: "Type", cell: (r) => fileType(r.key) },
              { id: "size", header: "Size", cell: (r) => formatBytes(r.size) },
              {
                id: "status",
                header: "Status",
                cell: (r) => (r.ok ? <StatusIndicator>Succeeded</StatusIndicator> : <StatusIndicator type="error">Failed</StatusIndicator>),
              },
              { id: "error", header: "Error", cell: (r) => r.error ?? "-" },
            ]}
          />
          <Box float="right">
            <Button variant="primary" onClick={() => router.push(folderHref(bucket, prefix))}>
              Close
            </Button>
          </Box>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  async function upload() {
    if (problem) return;
    setBusy(true);
    const form = new FormData();
    form.set("prefix", prefix);
    form.set(
      "settings",
      JSON.stringify({
        storageClass,
        encryption: encryptionSetting(encryption),
        checksum: checksum ?? undefined,
        tags,
        metadata: metadata.length ? metadata : undefined,
      }),
    );
    for (const item of items) {
      form.append("file", item.file);
      form.append("path", item.path);
    }
    const done = await run(
      () => api<{ results: Result[] }>(`/api/s3/buckets/${bucket}/objects`, { method: "POST", body: form }),
      undefined,
      { inlineError: true },
    );
    setBusy(false);
    if (done.ok) {
      await invalidate(`/api/s3/buckets/${bucket}/objects`);
      setResults(done.value.results);
    } else setError(done.error);
  }

  return (
    <ContentLayout
      header={
        <Header variant="h1" description="Add the files and folders you want to upload to S3.">
          Upload
        </Header>
      }
    >
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(folderHref(bucket, prefix))}>
              Cancel
            </Button>
            <Button variant="primary" loading={busy} disabled={items.length === 0 || !!problem} onClick={upload}>
              Upload
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <input ref={fileInput} type="file" multiple hidden aria-label="Choose files" onChange={(e) => { add(e.target.files, false); e.target.value = ""; }} />
          <input
            ref={folderInput}
            type="file"
            multiple
            hidden
            aria-label="Choose folder"
            {...({ webkitdirectory: "" } as Record<string, string>)}
            onChange={(e) => {
              add(e.target.files, true);
              e.target.value = "";
            }}
          />
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              add(e.dataTransfer.files, false);
            }}
          >
            <Table
              items={items}
              trackBy="path"
              selectionType="multi"
              selectedItems={selected}
              onSelectionChange={({ detail }) => setSelected(detail.selectedItems)}
              header={
                <Header
                  counter={`(${items.length}, ${formatBytes(items.reduce((n, i) => n + i.file.size, 0))})`}
                  description="All files and folders in this table will be uploaded. Drag and drop files here, or choose Add files or Add folder."
                  actions={
                    <SpaceBetween direction="horizontal" size="xs">
                      <Button
                        disabled={selected.length === 0}
                        onClick={() => {
                          setItems(items.filter((i) => !selected.includes(i)));
                          setSelected([]);
                        }}
                      >
                        Remove
                      </Button>
                      <Button onClick={() => fileInput.current?.click()}>Add files</Button>
                      <Button onClick={() => folderInput.current?.click()}>Add folder</Button>
                    </SpaceBetween>
                  }
                >
                  Files and folders
                </Header>
              }
              columnDefinitions={[
                { id: "name", header: "Name", cell: (i) => i.path.split("/").pop() },
                { id: "folder", header: "Folder", cell: (i) => (i.path.includes("/") ? `${i.path.slice(0, i.path.lastIndexOf("/"))}/` : "-") },
                { id: "type", header: "Type", cell: (i) => i.file.type || fileType(i.path) },
                { id: "size", header: "Size", cell: (i) => formatBytes(i.file.size) },
              ]}
              empty={
                <Box textAlign="center" color="inherit">
                  <b>No files or folders</b>
                  <Box color="inherit">You have not chosen any files or folders to upload.</Box>
                </Box>
              }
            />
          </div>
          <Container header={<Header variant="h2">Destination</Header>}>
            <SpaceBetween size="m">
              <Field label="Destination">{destination}</Field>
              <ExpandableSection headerText="Destination details">
                <ColumnLayout columns={2} variant="text-grid">
                  <Field label="Bucket Versioning">
                    {versioning === undefined ? "-" : versioning === "Unversioned" ? "Disabled" : versioning}
                  </Field>
                </ColumnLayout>
                {versioning === "Unversioned" && (
                  <Box variant="small" color="text-body-secondary">
                    When versioning is disabled, an upload with the same name as an existing object replaces it. You can
                    enable versioning on the bucket&apos;s Properties tab.
                  </Box>
                )}
              </ExpandableSection>
            </SpaceBetween>
          </Container>
          <Container>
            <ExpandableSection headerText="Properties" headerDescription="Specify storage class, encryption settings, tags, and more." variant="footer">
              <SpaceBetween size="l">
                <Container header={<Header variant="h3">Storage class</Header>}>
                  <StorageClassPicker value={storageClass} onChange={setStorageClass} />
                </Container>
                <Container header={<Header variant="h3">Server-side encryption settings</Header>}>
                  <EncryptionPicker value={encryption} onChange={setEncryption} />
                </Container>
                <Container
                  header={
                    <Header variant="h3" description="Checksum functions are used for additional data integrity verification of new objects.">
                      Additional checksums
                    </Header>
                  }
                >
                  <ChecksumPicker value={checksum} onChange={setChecksum} />
                </Container>
                <Container header={<Header variant="h3" description="You can use object tags to analyze, manage, and specify permissions for objects.">Tags - optional</Header>}>
                  <S3TagsEditor tags={tags} onChange={setTags} max={10} />
                </Container>
                <Container
                  header={
                    <Header variant="h3" description="Metadata is optional information provided as a name-value pair. User-defined keys start with x-amz-meta-.">
                      Metadata - optional
                    </Header>
                  }
                >
                  <MetadataEditor entries={metadata} onChange={setMetadata} />
                </Container>
              </SpaceBetween>
            </ExpandableSection>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
