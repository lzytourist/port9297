"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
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
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, SelectionTable, useVersioning, useSelection } from "@/components/s3";
import { api } from "@/lib/api";
import { deleteObjectsPhrase, folderHref, pathCrumbs, s3Uri } from "@/lib/s3";

export default function DeleteObjectsPage() {
  const { bucket } = useParams<{ bucket: string }>();
  const router = useRouter();
  const run = useAction();
  const selection = useSelection(bucket);
  const { versioning } = useVersioning(bucket);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [status, setStatus] = useState<{ deleted: number; errors: { key: string; message: string }[] } | null>(null);
  const prefix = selection?.prefix ?? "";
  useBreadcrumbs([...pathCrumbs(bucket, prefix), { text: "Delete objects", href: `/s3/buckets/${bucket}/delete-objects` }]);


  if (!selection || !versioning) return <StatusIndicator type="loading">Loading</StatusIndicator>;
  const back = folderHref(bucket, prefix);
  const permanent = selection.versions.length > 0 || versioning === "Unversioned";
  const phrase = deleteObjectsPhrase(versioning, selection.versions.length > 0);

  if (status) {
    return (
      <ContentLayout header={<Header variant="h1">Delete objects: status</Header>}>
        <SpaceBetween size="l">
          <Alert type={status.errors.length ? "error" : "success"}>
            {status.errors.length ? `Failed to delete ${status.errors.length} objects.` : "Successfully deleted objects."}
          </Alert>
          <Container header={<Header variant="h2">Summary</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Source">{s3Uri(bucket, prefix)}</Field>
              <Field label="Successfully deleted">
                <StatusIndicator>{`${status.deleted} objects`}</StatusIndicator>
              </Field>
              <Field label="Failed to delete">
                <StatusIndicator type={status.errors.length ? "error" : "success"}>{`${status.errors.length} objects`}</StatusIndicator>
              </Field>
            </ColumnLayout>
          </Container>
          {status.errors.length > 0 && (
            <Table
              items={status.errors}
              header={<Header>Failed to delete</Header>}
              columnDefinitions={[
                { id: "key", header: "Name", cell: (e) => e.key },
                { id: "message", header: "Error", cell: (e) => e.message },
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
    <ContentLayout header={<Header variant="h1">Delete objects</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(back)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={typed !== phrase}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () =>
                    api<{ deleted: number; errors: { key: string; message: string }[] }>(`/api/s3/buckets/${bucket}/objects`, {
                      method: "DELETE",
                      body: JSON.stringify({ keys: selection.keys, prefixes: selection.prefixes, versions: selection.versions }),
                    }),
                  undefined,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${bucket}/objects`);
                  setStatus(done.value);
                } else setError(done.error);
              }}
            >
              Delete objects
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Alert type="warning">
            {permanent ? (
              <ul>
                <li>Deleting the specified objects can&apos;t be undone.</li>
                {selection.prefixes.length > 0 && <li>Deleting a folder deletes all objects in it.</li>}
              </ul>
            ) : (
              <ul>
                <li>
                  Because Bucket Versioning is {versioning === "Enabled" ? "enabled" : "suspended"}, deleting the specified
                  objects adds delete markers to them. The previous versions are kept, and you can restore them by deleting
                  the delete markers.
                </li>
                <li>To permanently delete specific versions, turn on Show versions and select the versions.</li>
              </ul>
            )}
          </Alert>
          <SelectionTable selection={selection} />
          <Container header={<Header variant="h2">{permanent ? "Permanently delete objects?" : "Delete objects?"}</Header>}>
            <FormField label={<>To confirm deletion, type <i>{phrase}</i> in the text input field.</>}>
              <Input value={typed} placeholder={phrase} onChange={({ detail }) => setTyped(detail.value)} />
            </FormField>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
