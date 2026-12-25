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
import { queueCrumbs, refreshQueues, useQueue } from "@/components/sqs";
import { queueHref, type QueueDetails } from "@/lib/sqs";

/**
 * A queue action page (redrive, subscribe, Lambda trigger): loads the queue, shows the form,
 * runs `submit`, and goes back to the queue's `tab` with a success message.
 */
export function QueueActionPage<T>(props: {
  title: string;
  description?: string;
  tab: string;
  initial: T;
  render: (value: T, set: (v: T) => void, queue: QueueDetails) => React.ReactNode;
  error: (value: T, queue: QueueDetails) => string | null;
  submit: (queue: QueueDetails, value: T) => Promise<unknown>;
  success: string;
  saveLabel: string;
}) {
  const name = decodeURIComponent(useParams<{ queue: string }>().queue);
  const { data: queue, error: loadError } = useQueue(name);
  const router = useRouter();
  const run = useAction();
  const [value, setValue] = useState<T>(props.initial);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  useBreadcrumbs(queueCrumbs(name, { text: props.title, href: "#" }));
  if (loadError) return <Alert type="error" header="Couldn't load the queue">{loadError.message}</Alert>;
  if (!queue) return <StatusIndicator type="loading">Loading queue</StatusIndicator>;
  const back = queueHref(name, props.tab);
  const problem = props.error(value, queue);
  return (
    <ContentLayout header={<Header variant="h1" description={props.description}>{props.title}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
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
                if (problem) return;
                setBusy(true);
                const done = await run(() => props.submit(queue, value), props.success, { successPath: queueHref(name), inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshQueues(name);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              {props.saveLabel}
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          {props.render(value, setValue, queue)}
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
