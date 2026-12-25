"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshSns, subscriptionCrumbs, SubscriptionFormSections } from "@/components/sns";
import { api } from "@/lib/api";
import { defaultSubscriptionForm, subscriptionFormError, subscriptionHref, topicHref, topicNameOf } from "@/lib/sns";

export default function CreateSubscriptionPage() {
  return (
    <Suspense>
      <CreateSubscription />
    </Suspense>
  );
}

function CreateSubscription() {
  const topic = useSearchParams().get("topic") ?? "";
  useBreadcrumbs(subscriptionCrumbs(undefined, { text: "Create subscription", href: "/sns/create-subscription" }));
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(() => defaultSubscriptionForm(topic));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = subscriptionFormError(form, true);
  const back = topic ? topicHref(topicNameOf(topic)) : "/sns/subscriptions";
  return (
    <ContentLayout header={<Header variant="h1">Create subscription</Header>}>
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
                const done = await run(() => api<{ arn: string }>("/api/sns/subscriptions", { method: "POST", body: JSON.stringify({ form }) }), (r) => `Subscription to ${topicNameOf(form.topicArn)} created successfully. The ARN of the subscription is ${r.arn}.`, {
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshSns(topicNameOf(form.topicArn));
                  // A subscription waiting for its endpoint to confirm it has no page yet: show the topic's list instead.
                  const pending = ["http", "https", "email", "email-json"].includes(form.protocol);
                  router.push(pending ? topicHref(topicNameOf(form.topicArn)) : subscriptionHref(done.value.arn));
                } else setError(done.error);
              }}
            >
              Create subscription
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <SubscriptionFormSections form={form} set={setForm} creating />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
