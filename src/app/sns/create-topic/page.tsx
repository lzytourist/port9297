"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshSns, topicCrumbs, TopicFormSections } from "@/components/sns";
import { api } from "@/lib/api";
import { defaultTopicForm, topicFormError, topicHref } from "@/lib/sns";

export default function CreateTopicPage() {
  useBreadcrumbs(topicCrumbs(undefined, { text: "Create topic", href: "/sns/create-topic" }));
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(defaultTopicForm);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = topicFormError(form, true);
  return (
    <ContentLayout header={<Header variant="h1">Create topic</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/sns")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api("/api/sns/topics", { method: "POST", body: JSON.stringify({ form }) }), `Topic ${form.name} created successfully.`, {
                  successPath: topicHref(form.name),
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshSns();
                  router.push(topicHref(form.name));
                } else setError(done.error);
              }}
            >
              Create topic
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <TopicFormSections form={form} set={setForm} creating />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
