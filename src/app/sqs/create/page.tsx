"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { QueueFormSections, queueCrumbs, refreshQueues } from "@/components/sqs";
import { api } from "@/lib/api";
import { defaultQueueForm, queueFormError, queueHref } from "@/lib/sqs";

export default function CreateQueuePage() {
  useBreadcrumbs(queueCrumbs(undefined, { text: "Create queue", href: "/sqs/create" }));
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(defaultQueueForm);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = queueFormError(form, true);
  return (
    <ContentLayout header={<Header variant="h1">Create queue</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/sqs")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api("/api/sqs/queues", { method: "POST", body: JSON.stringify({ form }) }), `The queue ${form.name} was created.`, {
                  successPath: queueHref(form.name),
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshQueues();
                  router.push(queueHref(form.name));
                } else setError(done.error);
              }}
            >
              Create queue
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <QueueFormSections form={form} set={setForm} creating />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
