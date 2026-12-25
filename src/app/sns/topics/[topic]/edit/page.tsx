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
import { refreshSns, topicCrumbs, TopicFormSections, topicPath, useTopic } from "@/components/sns";
import { api } from "@/lib/api";
import { topicFormError, topicFormFrom, topicHref, type TopicDetails, type TopicForm } from "@/lib/sns";

export default function EditTopicPage() {
  const name = decodeURIComponent(useParams<{ topic: string }>().topic);
  const { data, error } = useTopic(name);
  useBreadcrumbs(topicCrumbs(name, { text: "Edit", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the topic">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading topic</StatusIndicator>;
  return <EditTopic topic={data} />;
}

function EditTopic({ topic }: { topic: TopicDetails }) {
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState<TopicForm>(() => topicFormFrom(topic.name, topic.attributes, topic.tags));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = topicFormError(form, false);
  return (
    <ContentLayout header={<Header variant="h1">Edit {topic.name}</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(topicHref(topic.name))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api(topicPath(topic.name), { method: "PUT", body: JSON.stringify({ form }) }), `Topic ${topic.name} saved successfully.`, {
                  successPath: topicHref(topic.name),
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshSns(topic.name);
                  router.push(topicHref(topic.name));
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <TopicFormSections form={form} set={setForm} creating={false} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
