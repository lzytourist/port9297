"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { bucketHref } from "@/lib/s3";

export default function DeleteBucketPage() {
  const { bucket } = useParams<{ bucket: string }>();
  useBreadcrumbs([
    { text: "S3", href: "/s3" },
    { text: "General purpose buckets", href: "/s3" },
    { text: bucket, href: bucketHref(bucket) },
    { text: "Delete bucket", href: `/s3/buckets/${bucket}/delete` },
  ]);
  const router = useRouter();
  const run = useAction();
  // Always checked afresh: uploads, deletes and copies elsewhere change whether it's empty.
  const { data } = useApi<{ empty: boolean }>(`/api/s3/buckets/${bucket}`, { dedupingInterval: 0, revalidateOnMount: true });
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);

  return (
    <ContentLayout header={<Header variant="h1">Delete bucket</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/s3")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              disabled={typed !== bucket || data?.empty === false}
              onClick={async () => {
                setBusy(true);
                const done = await run(
                  () => api(`/api/s3/buckets/${bucket}`, { method: "DELETE" }),
                  `Successfully deleted bucket "${bucket}".`,
                  { successPath: "/s3", inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await invalidate("/api/s3/buckets");
                  router.push("/s3");
                } else setError(done.error);
              }}
            >
              Delete bucket
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {data?.empty === false && (
            <Alert
              type="error"
              header="This bucket is not empty"
              action={<Button onClick={() => router.push(`/s3/buckets/${bucket}/empty`)}>Empty bucket</Button>}
            >
              Buckets must be empty before they can be deleted. To delete all objects in the bucket, use the empty bucket
              configuration.
            </Alert>
          )}
          <Alert type="warning">
            <ul>
              <li>Deleting a bucket can&apos;t be undone.</li>
              <li>Bucket names are unique. If you delete a bucket, another AWS user can use the name.</li>
            </ul>
          </Alert>
          <Container header={<Header variant="h2">Delete bucket &quot;{bucket}&quot;?</Header>}>
            <FormField label={<>To confirm deletion, enter the name of the bucket in the text input field.</>}>
              <Input value={typed} placeholder={bucket} onChange={({ detail }) => setTyped(detail.value)} />
            </FormField>
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
