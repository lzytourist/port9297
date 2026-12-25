"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { QueueFormSections, queueCrumbs, queuePath, refreshQueues, useQueue } from "@/components/sqs";
import { api } from "@/lib/api";
import { queueFormError, queueFormFrom, queueHref, type QueueDetails } from "@/lib/sqs";

export default function EditQueuePage() {
  const name = decodeURIComponent(useParams<{ queue: string }>().queue);
  const { data, error } = useQueue(name);
  useBreadcrumbs(queueCrumbs(name, { text: "Edit", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the queue">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading queue</StatusIndicator>;
  return <EditQueue queue={data} />;
}

function EditQueue({ queue }: { queue: QueueDetails }) {
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(() => queueFormFrom(queue.name, queue.attributes, queue.tags));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = queueFormError(form, false);
  return (
    <ContentLayout header={<Header variant="h1" description={`${queue.type === "fifo" ? "FIFO" : "Standard"} queue. The type can't be changed.`}>Edit {queue.name}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(queueHref(queue.name))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api(queuePath(queue.name), { method: "PUT", body: JSON.stringify({ form }) }), `The queue ${queue.name} was updated.`, {
                  successPath: queueHref(queue.name),
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshQueues(queue.name);
                  router.push(queueHref(queue.name));
                } else setError(done.error);
              }}
            >
              Save
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <QueueFormSections form={form} set={setForm} creating={false} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
