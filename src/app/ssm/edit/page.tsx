"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { parameterCrumbs, ParameterFormSections, parameterPath, refreshParameters } from "@/components/ssm";
import { api } from "@/lib/api";
import { parameterFormError, parameterFormFrom, parameterHref, type ParameterDetails, type ParameterForm } from "@/lib/ssm";

export default function EditParameterPage() {
  return (
    <Suspense>
      <EditParameterLoader />
    </Suspense>
  );
}

function EditParameterLoader() {
  const name = useSearchParams().get("name") ?? "";
  // The form starts from the decrypted value, as the console's Edit does.
  const { data, error } = useApi<ParameterDetails>(parameterPath(name, undefined, "&decrypt=1"), { revalidateOnFocus: false });
  useBreadcrumbs(parameterCrumbs(name, { text: "Edit", href: "#" }));
  if (error) return <Alert type="error" header="Couldn't load the parameter">{error.message}</Alert>;
  if (!data) return <StatusIndicator type="loading">Loading parameter</StatusIndicator>;
  return <EditParameter p={data} />;
}

function EditParameter({ p }: { p: ParameterDetails }) {
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState<ParameterForm>(() => parameterFormFrom(p));
  const [now] = useState(() => new Date());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = parameterFormError(form, false, now);
  return (
    <ContentLayout header={<Header variant="h1" description={p.name}>Edit parameter</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(parameterHref(p.name))}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api<{ version: number }>(parameterPath(p.name), { method: "PUT", body: JSON.stringify({ form }) }), (r) => `Edit parameter request succeeded: ${p.name} is now version ${r.version}.`, {
                  successPath: "/ssm/parameter",
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshParameters();
                  router.push(parameterHref(p.name));
                } else setError(done.error);
              }}
            >
              Save changes
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <ParameterFormSections form={form} set={setForm} creating={false} wasAdvanced={p.tier === "Advanced"} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
