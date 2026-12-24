"use client";

import { Suspense, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Table from "@cloudscape-design/components/table";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { BrowseS3Modal, Field, parseS3Path, SelectionTable, useSelection } from "@/components/s3";
import { useCopySettings } from "@/components/s3-copy";
import { api } from "@/lib/api";
import { folderHref, pathCrumbs, s3Uri, type VersioningStatus } from "@/lib/s3";

export default function CopyPage() {
  return (
    <Suspense>
      <CopyObjects />
    </Suspense>
  );
}

function CopyObjects() {
  const { bucket } = useParams<{ bucket: string }>();
  const move = useSearchParams().get("mode") === "move";
  const verb = move ? "Move" : "Copy";
  const router = useRouter();
  const run = useAction();
  const selection = useSelection(bucket);
  const [path, setPath] = useState("");
  const [browsing, setBrowsing] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [status, setStatus] = useState<{ copied: number; failed: { key: string; message: string }[] } | null>(null);
  const copy = useCopySettings();
  const prefix = selection?.prefix ?? "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: verb, href: `/s3/buckets/${bucket}/copy` }]);
  const destination = parseS3Path(path);
  const { data: destVersioning } = useApi<{ versioning: VersioningStatus }>(
    destination ? `/api/s3/buckets/${destination.bucket}/settings?tab=properties` : null,
  );


  if (!selection) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const back = folderHref(bucket, prefix);
  const pathError = !destination ? "Enter a destination such as s3://bucket/folder/." : null;

  if (status) {
    return (
      <ContentLayout header={<Header variant="h1">{`${verb}: status`}</Header>}>
        <SpaceBetween size="l">
          <Alert type={status.failed.length ? "error" : "success"}>
            {status.failed.length ? `${status.failed.length} objects failed.` : `Successfully ${move ? "moved" : "copied"} objects.`}
          </Alert>
          <Container header={<Header variant="h2">Summary</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Source">{s3Uri(bucket, prefix)}</Field>
              <Field label="Destination">{s3Uri(destination!.bucket, destination!.prefix)}</Field>
              <Field label="Succeeded">
                <StatusIndicator>{`${status.copied} objects`}</StatusIndicator>
              </Field>
            </ColumnLayout>
          </Container>
          {status.failed.length > 0 && (
            <Table
              items={status.failed}
              header={<Header>Failed</Header>}
              columnDefinitions={[
                { id: "key", header: "Name", cell: (f) => f.key },
                { id: "message", header: "Error", cell: (f) => f.message },
              ]}
            />
          )}
          <Box float="right">
            <Button variant="primary" onClick={() => router.push(back)}>
              Close
            </Button>
          </Box>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  return (
    <ContentLayout header={<Header variant="h1">{verb}</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (pathError || copy.error) return;
                setBusy(true);
                const done = await run(
                  () =>
                    api<{ copied: number; failed: { key: string; message: string }[] }>(`/api/s3/buckets/${bucket}/copy`, {
                      method: "POST",
                      body: JSON.stringify({
                        keys: selection.keys,
                        prefixes: selection.prefixes,
                        sourcePrefix: prefix,
                        destination,
                        mode: copy.mode,
                        settings: copy.settings,
                        move,
                      }),
                    }),
                  undefined,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${bucket}/objects`);
                  if (destination) await invalidate(`/api/s3/buckets/${destination.bucket}/objects`);
                  setStatus(done.value);
                } else setError(done.error);
              }}
            >
              {verb}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Source</Header>}>
            <SpaceBetween size="m">
              <Field label="Source">{s3Uri(bucket, prefix)}</Field>
              <SelectionTable selection={selection} />
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2">Destination</Header>}>
            <SpaceBetween size="m">
              <FormField
                label="Destination"
                description="Format: s3://bucket/prefix"
                errorText={touched ? pathError : undefined}
                secondaryControl={<Button onClick={() => setBrowsing(true)}>Browse S3</Button>}
              >
                <Input value={path} placeholder="s3://bucket/prefix/" onChange={({ detail }) => setPath(detail.value)} />
              </FormField>
              {destVersioning?.versioning === "Unversioned" && (
                <Alert type="warning" header="Bucket Versioning is disabled for the destination bucket">
                  Objects with the same name in the destination are overwritten. To keep the earlier versions, enable Bucket
                  Versioning on the destination bucket&apos;s Properties tab.
                </Alert>
              )}
              {move && (
                <Alert type="info">
                  Moving copies the objects to the destination and then deletes them from the source.
                </Alert>
              )}
            </SpaceBetween>
          </Container>
          {copy.form}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
      {browsing && (
        <BrowseS3Modal
          onDismiss={() => setBrowsing(false)}
          onChoose={(p) => {
            setPath(p);
            setBrowsing(false);
          }}
        />
      )}
    </ContentLayout>
  );
}
