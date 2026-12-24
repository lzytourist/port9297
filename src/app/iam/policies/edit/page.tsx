"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Checkbox from "@cloudscape-design/components/checkbox";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import Wizard from "@cloudscape-design/components/wizard";
import Alert from "@cloudscape-design/components/alert";
import CodeBlock from "@/components/CodeBlock";
import { PolicyEditor, WIZARD_STRINGS } from "@/components/iam";
import { invalidate, useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { policyDocumentError, policyHref } from "@/lib/iam";

function EditForm({ arn, name, initial, versions }: { arn: string; name: string; initial: string; versions: number }) {
  const router = useRouter();
  const run = useAction();
  const href = policyHref(arn);
  const [step, setStep] = useState(0);
  const [document, setDocument] = useState(initial);
  const [setAsDefault, setSetAsDefault] = useState(true);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = policyDocumentError(document);
  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Save changes" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(href)}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > 0 && problem) {
          setTouched(true);
          return;
        }
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        setBusy(true);
        const done = await run(
          () =>
            api(`/api/iam/policy/versions?arn=${encodeURIComponent(arn)}`, {
              method: "POST",
              body: JSON.stringify({ document, setAsDefault }),
            }),
          `Policy ${name} updated.`,
          { successPath: "/iam/policies/details", inlineError: true },
        );
        setBusy(false);
        if (done.ok) {
          await invalidate(`/api/iam/policy`);
          router.push(href);
        }
        else setError(done.error);
      }}
      steps={[
        {
          title: "Modify permissions",
          description: `Edit ${name} by changing its JSON.`,
          content: <PolicyEditor value={document} onChange={setDocument} error={touched ? problem : null} />,
        },
        {
          title: "Review and save",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Permissions defined in this policy</Header>}>
                <CodeBlock label="Policy document" code={problem ? document : JSON.stringify(JSON.parse(document), null, 4)} />
              </Container>
              <Container header={<Header variant="h2">Set this new version as the default</Header>}>
                <SpaceBetween size="s">
                  <Checkbox checked={setAsDefault} onChange={({ detail }) => setSetAsDefault(detail.checked)}>
                    Set this new version as the default.
                  </Checkbox>
                  {versions >= 5 && (
                    <Alert type="warning">
                      This policy already has five versions, the most it can have. Delete a version on the Policy versions
                      tab before you save.
                    </Alert>
                  )}
                </SpaceBetween>
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}

function EditPolicy() {
  const arn = useSearchParams().get("arn") ?? "";
  const { data, error } = useApi<{ name: string; document: unknown; versions: unknown[] }>(
    `/api/iam/policy?arn=${encodeURIComponent(arn)}`,
  );
  useBreadcrumbs([
    { text: "IAM", href: "/iam" },
    { text: "Policies", href: "/iam/policies" },
    { text: data?.name ?? "Policy", href: policyHref(arn) },
    { text: "Edit policy", href: `/iam/policies/edit?arn=${encodeURIComponent(arn)}` },
  ]);
  if (!data) return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading policy"}</StatusIndicator>;
  return (
    <EditForm arn={arn} name={data.name} initial={JSON.stringify(data.document, null, 4)} versions={data.versions.length} />
  );
}

export default function EditPolicyPage() {
  return (
    <Suspense>
      <EditPolicy />
    </Suspense>
  );
}
