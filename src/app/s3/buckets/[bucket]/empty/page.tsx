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
import { invalidate } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { bucketHref } from "@/lib/s3";

export default function EmptyBucketPage() {
  const { bucket } = useParams<{ bucket: string }>();
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: bucket, href: bucketHref(bucket) },
    { text: "Empty bucket", href: `/s3/buckets/${bucket}/empty` },
  ]);
  const router = useRouter();
  const run = useAction();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const [status, setStatus] = useState<{ deleted: number; errors: { key: string; message: string }[] } | null>(null);

  if (status) {
    return (
      <ContentLayout header={<Header variant="h1">Empty bucket: Status</Header>}>
        <SpaceBetween size="l">
          <Alert type={status.errors.length ? "error" : "success"}>
            {status.errors.length
              ? `Couldn't delete ${status.errors.length} objects from "${bucket}".`
              : `Successfully emptied bucket "${bucket}".`}
          </Alert>
          <Container header={<Header variant="h2">Summary</Header>}>
            <ColumnLayout columns={3} variant="text-grid">
              <Field label="Source">{`s3://${bucket}`}</Field>
              <Field label="Successfully deleted">
                <StatusIndicator>{`${status.deleted} objects`}</StatusIndicator>
              </Field>
              <Field label="Failed to delete">
                <StatusIndicator type={status.errors.length ? "error" : "success"}>{`${status.errors.length} objects`}</StatusIndicator>
              </Field>
            </ColumnLayout>
          </Container>
          <Box float="right">
            <Button variant="primary" onClick={() => router.push("/s3")}>
              Exit
            </Button>
          </Box>
        </SpaceBetween>
      </ContentLayout>
    );
  }

  return (
    <ContentLayout header={<Header variant="h1">Empty bucket</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/s3")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={typed !== bucket}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () => api<{ deleted: number; errors: { key: string; message: string }[] }>(`/api/s3/buckets/${bucket}/empty`, { method: "POST" }),
                  undefined,
                  { inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate(`/api/s3/buckets/${bucket}/objects`);
                  await invalidate(`/api/s3/buckets/${bucket}`);
                  setStatus(done.value);
                } else setError(done.error);
              }}
            >
              Empty
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Alert type="warning">
            <ul>
              <li>Emptying the bucket deletes all objects in the bucket and can&apos;t be undone.</li>
              <li>Objects added to the bucket while the empty bucket action is in progress might be deleted.</li>
              <li>To prevent new objects from being added to this bucket while the empty bucket action is in progress, you might need to update your bucket policy to stop objects from being added to the bucket.</li>
            </ul>
          </Alert>
          <Container header={<Header variant="h2">Permanently delete all objects in bucket &quot;{bucket}&quot;?</Header>}>
            <FormField label={<>To confirm deletion, enter <i>{bucket}</i> in the text input field.</>}>
              <Input value={typed} placeholder={bucket} onChange={({ detail }) => setTyped(detail.value)} />
            </FormField>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
