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
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { refreshSns, subscriptionCrumbs, SubscriptionFormSections, subscriptionPath } from "@/components/sns";
import { api } from "@/lib/api";
import { subscriptionFormError, subscriptionFormFrom, subscriptionHref, topicNameOf, type SubscriptionDetails, type SubscriptionForm } from "@/lib/sns";

export default function EditSubscriptionPage() {
  const arn = decodeURIComponent(useParams<{ arn: string }>().arn);
  const { data, error } = useApi<SubscriptionDetails>(subscriptionPath(arn));
  useBreadcrumbs(subscriptionCrumbs(arn, { text: "Edit", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the subscription">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading subscription</StatusIndicator>;
  return <EditSubscription s={data} />;
}

function EditSubscription({ s }: { s: SubscriptionDetails }) {
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState<SubscriptionForm>(() => subscriptionFormFrom(s));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = subscriptionFormError(form, false);
  const back = subscriptionHref(s.arn);
  return (
    <ContentLayout header={<Header variant="h1">Edit subscription: {s.id}</Header>}>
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
                const done = await run(() => api(subscriptionPath(s.arn), { method: "PUT", body: JSON.stringify({ form }) }), `Subscription ${s.id} saved successfully.`, { successPath: back, inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await Promise.all([invalidate(subscriptionPath(s.arn)), refreshSns(topicNameOf(s.topicArn))]);
                  router.push(back);
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <SubscriptionFormSections form={form} set={setForm} creating={false} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
