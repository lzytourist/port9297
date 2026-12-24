"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ButtonDropdown from "@cloudscape-design/components/button-dropdown";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import FileUpload from "@cloudscape-design/components/file-upload";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Modal from "@cloudscape-design/components/modal";
import Select from "@cloudscape-design/components/select";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import CodeEditor from "@/components/CodeEditor";
import { useApi } from "@/components/InstanceProvider";
import { refreshFunction } from "@/components/lambda";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatBytes, formatDate } from "@/lib/format";
import { runtimeLabel, type FunctionDetails } from "@/lib/lambda";

/** "Code source": the editor with Deploy and Test, and "Upload from". */
export function CodeSource(props: {
  name: string;
  details: FunctionDetails;
  readOnly: boolean;
  testing: boolean;
  onTest: () => void;
}) {
  const run = useAction();
  const editable = props.details.files.filter((f) => f.content !== null);
  const [selectedPath, setSelectedPath] = useState(editable[0]?.path ?? "");
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [deploying, setDeploying] = useState(false);
  const [upload, setUpload] = useState<"zip" | "s3" | null>(null);

  const file = props.details.files.find((f) => f.path === selectedPath);
  const value = edits[selectedPath] ?? file?.content ?? "";
  const changed = Object.entries(edits).some(([p, c]) => c !== props.details.files.find((f) => f.path === p)?.content);

  async function deploy() {
    setDeploying(true);
    const done = await run(
      () => api(`/api/lambda/functions/${props.name}/code`, { method: "PUT", body: JSON.stringify({ files: edits }) }),
      `Successfully updated the function ${props.name}.`,
    );
    setDeploying(false);
    if (done.ok) {
      setEdits({});
      await refreshFunction(props.name);
    }
  }

  return (
    <Container
      header={
        <Header
          variant="h2"
          description={props.readOnly ? "A published version's code can't be changed." : "Edit your code, then choose Deploy to save it. Test runs the deployed code."}
          actions={
            !props.readOnly && (
              <ButtonDropdown
                items={[
                  { id: "zip", text: ".zip file" },
                  { id: "s3", text: "Amazon S3 location" },
                ]}
                onItemClick={({ detail }) => setUpload(detail.id as "zip" | "s3")}
              >
                Upload from
              </ButtonDropdown>
            )
          }
        >
          Code source
        </Header>
      }
    >
      <SpaceBetween size="s">
        {props.details.codeError && <StatusIndicator type="error">{props.details.codeError}</StatusIndicator>}
        <SpaceBetween direction="horizontal" size="xs" alignItems="center">
          {!props.readOnly && (
            <Button variant="primary" onClick={deploy} loading={deploying} disabled={!changed}>
              Deploy
            </Button>
          )}
          <Button onClick={props.onTest} loading={props.testing} disabled={changed}>
            Test
          </Button>
          {changed && <StatusIndicator type="warning">You have undeployed changes.</StatusIndicator>}
        </SpaceBetween>
        {props.details.files.length > 1 && (
          <Select
            ariaLabel="File"
            selectedOption={{ value: selectedPath, label: selectedPath }}
            onChange={({ detail }) => setSelectedPath(detail.selectedOption.value ?? "")}
            options={props.details.files.map((f) => ({
              value: f.path,
              label: f.path,
              description: formatBytes(f.size),
              disabled: f.content === null,
              disabledReason: "Binary or large files can't be edited here.",
            }))}
          />
        )}
        {file ? (
          <CodeEditor
            ariaLabel={`Code: ${file.path}`}
            value={value}
            readOnly={props.readOnly || file.content === null}
            onChange={(next) => setEdits((all) => ({ ...all, [file.path]: next }))}
            rows={22}
          />
        ) : (
          <Box color="text-body-secondary">This function has no files that can be edited here.</Box>
        )}
      </SpaceBetween>
      {upload === "zip" && <ZipUploadModal name={props.name} onDismiss={() => setUpload(null)} />}
      {upload === "s3" && <S3UploadModal name={props.name} onDismiss={() => setUpload(null)} />}
    </Container>
  );
}

function UploadFooter(props: { onCancel: () => void; busy: boolean; disabled: boolean; onSave: () => void }) {
  return (
    <Box float="right">
      <SpaceBetween direction="horizontal" size="xs">
        <Button variant="link" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button variant="primary" loading={props.busy} disabled={props.disabled} onClick={props.onSave}>
          Save
        </Button>
      </SpaceBetween>
    </Box>
  );
}

function ZipUploadModal(props: { name: string; onDismiss: () => void }) {
  const run = useAction();
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      onDismiss={props.onDismiss}
      header="Upload a .zip file"
      footer={
        <UploadFooter
          onCancel={props.onDismiss}
          busy={busy}
          disabled={!files.length}
          onSave={async () => {
            setBusy(true);
            const form = new FormData();
            form.set("zip", files[0]);
            const done = await run(
              () => api(`/api/lambda/functions/${props.name}/code`, { method: "PUT", body: form }),
              `Successfully updated the function ${props.name}.`,
              { inlineError: true },
            );
            setBusy(false);
            if (done.ok) {
              await refreshFunction(props.name);
              props.onDismiss();
            } else setError(done.error);
          }}
        />
      }
    >
      <SpaceBetween size="m">
        <FormField label=".zip file" description="The handler file must be at the top level of the .zip file." constraintText="For files larger than 10 MB, consider uploading using Amazon S3. Maximum 50 MB.">
          <FileUpload
            value={files}
            accept=".zip,application/zip"
            onChange={({ detail }) => setFiles(detail.value)}
            showFileSize
            i18nStrings={{
              uploadButtonText: () => "Upload",
              dropzoneText: () => "Drop a .zip file to upload",
              removeFileAriaLabel: () => "Remove file",
              errorIconAriaLabel: "Error",
              warningIconAriaLabel: "Warning",
            }}
          />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

function S3UploadModal(props: { name: string; onDismiss: () => void }) {
  const run = useAction();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const valid = /^s3:\/\/[^/]+\/.+\.zip$/.test(link.trim());
  return (
    <Modal
      visible
      onDismiss={props.onDismiss}
      header="Upload a file from Amazon S3"
      footer={
        <UploadFooter
          onCancel={props.onDismiss}
          busy={busy}
          disabled={!valid}
          onSave={async () => {
            setBusy(true);
            const done = await run(
              () => api(`/api/lambda/functions/${props.name}/code`, { method: "PUT", body: JSON.stringify({ s3Link: link }) }),
              `Successfully updated the function ${props.name}.`,
              { inlineError: true },
            );
            setBusy(false);
            if (done.ok) {
              await refreshFunction(props.name);
              props.onDismiss();
            } else setError(done.error);
          }}
        />
      }
    >
      <SpaceBetween size="m">
        <FormField label="Amazon S3 link URL" description="Paste the S3 URI of the .zip file. The bucket must be in the same Region as the function." constraintText="For example: s3://bucket-name/path/function.zip">
          <Input value={link} placeholder="s3://bucket/path/function.zip" onChange={({ detail }) => setLink(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** "Code properties", "Runtime settings" and "Layers" below the editor. */
export function CodeDetails(props: { name: string; details: FunctionDetails; readOnly: boolean }) {
  const router = useRouter();
  const c = props.details.config;
  return (
    <SpaceBetween size="l">
      <Container header={<Header variant="h2">Code properties</Header>}>
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Package size">{formatBytes(c.codeSize)}</Field>
          <Field label="SHA256 hash">
            <Box variant="code">{c.codeSha256 ?? "-"}</Box>
          </Field>
          <Field label="Last modified">{formatDate(c.lastModified)}</Field>
        </ColumnLayout>
      </Container>
      <Container
        header={
          <Header variant="h2" actions={!props.readOnly && <Button onClick={() => router.push(`/lambda/functions/${props.name}/edit-runtime`)}>Edit</Button>}>
            Runtime settings
          </Header>
        }
      >
        <ColumnLayout columns={3} variant="text-grid">
          <Field label="Runtime">{runtimeLabel(c.runtime)}</Field>
          <Field label="Handler">{c.handler ?? "-"}</Field>
          <Field label="Architecture">{c.architecture}</Field>
        </ColumnLayout>
      </Container>
      <LayersTable name={props.name} layers={c.layers} readOnly={props.readOnly} />
    </SpaceBetween>
  );
}

interface LayerVersionDetails {
  compatibleRuntimes: string[];
  compatibleArchitectures: string[];
}

function LayerRow({ arn }: { arn: string }) {
  const { data } = useApi<LayerVersionDetails>(`/api/lambda/layers?arn=${encodeURIComponent(arn)}`);
  return <>{data ? data.compatibleRuntimes.map(runtimeLabel).join(", ") || "-" : "…"}</>;
}

function LayersTable(props: { name: string; layers: { arn: string }[]; readOnly: boolean }) {
  const router = useRouter();
  const rows = props.layers.map((l, i) => {
    const parts = l.arn.split(":");
    return { order: i + 1, arn: l.arn, name: parts[6], version: parts[7] };
  });
  return (
    <Table
      items={rows}
      header={
        <Header
          counter={`(${rows.length})`}
          description="A layer is a .zip file archive that contains libraries, a custom runtime, or other dependencies."
          actions={
            !props.readOnly && (
              <SpaceBetween direction="horizontal" size="xs">
                <Button disabled={!rows.length} onClick={() => router.push(`/lambda/functions/${props.name}/edit-layers`)}>
                  Edit
                </Button>
                <Button disabled={rows.length >= 5} onClick={() => router.push(`/lambda/functions/${props.name}/add-layer`)}>
                  Add a layer
                </Button>
              </SpaceBetween>
            )
          }
        >
          Layers
        </Header>
      }
      columnDefinitions={[
        { id: "order", header: "Merge order", cell: (r) => r.order },
        { id: "name", header: "Name", cell: (r) => r.name },
        { id: "version", header: "Layer version", cell: (r) => r.version },
        { id: "runtimes", header: "Compatible runtimes", cell: (r) => <LayerRow arn={r.arn} /> },
        { id: "arn", header: "Version ARN", cell: (r) => r.arn },
      ]}
      empty={<Box textAlign="center" color="inherit">There is no data to display.</Box>}
    />
  );
}
