"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { parameterCrumbs, ParameterFormSections, refreshParameters } from "@/components/ssm";
import { api } from "@/lib/api";
import { defaultParameterForm, parameterFormError, parameterHref } from "@/lib/ssm";

export default function CreateParameterPage() {
  useBreadcrumbs(parameterCrumbs(undefined, { text: "Create parameter", href: "/ssm/create" }));
  const router = useRouter();
  const run = useAction();
  const [form, setForm] = useState(defaultParameterForm);
  const [now] = useState(() => new Date());
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = parameterFormError(form, true, now);
  return (
    <ContentLayout header={<Header variant="h1">Create parameter</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/ssm")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                // An aws:ec2:image parameter is checked after it's created, so it may not be there to open.
                const image = form.type === "String" && form.dataType === "aws:ec2:image";
                const done = await run(() => api("/api/ssm/parameters", { method: "POST", body: JSON.stringify({ form }) }), `Create parameter request succeeded: ${form.name}.`, {
                  successPath: image ? "/ssm" : "/ssm/parameter",
                  inlineError: true,
                });
                setBusy(false);
                if (done.ok) {
                  await refreshParameters();
                  router.push(image ? "/ssm" : parameterHref(form.name));
                } else setError(done.error);
              }}
            >
              Create parameter
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <ParameterFormSections form={form} set={setForm} creating />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
