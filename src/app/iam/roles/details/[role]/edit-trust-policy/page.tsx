"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import StatusIndicator from "@cloudscape-design/components/status-indicator";
import { PolicyEditor } from "@/components/iam";
import { usePrincipalBreadcrumbs, refreshPrincipal } from "@/components/iam-pages";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { policyDocumentError, roleHref } from "@/lib/iam";

function TrustEditor({ role, initial }: { role: string; initial: string }) {
  const router = useRouter();
  const run = useAction();
  const href = roleHref(role);
  const [document, setDocument] = useState(initial);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = policyDocumentError(document, { trust: true });
  return (
    <ContentLayout header={<Header variant="h1">Edit trust policy</Header>}>
      <Form
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push(href)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(
                  () => api(`/api/iam/roles/${role}/trust`, { method: "PUT", body: JSON.stringify({ document }) }),
                  "Trust policy updated.",
                  { successPath: href, inlineError: true },
                );
                setBusy(false);
                if (done.ok) {
                  await refreshPrincipal("role", role);
                  router.push(href);
                }
                else setError(done.error);
              }}
            >
              Update policy
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <PolicyEditor label="Trust policy" value={document} onChange={setDocument} error={touched ? problem : null} />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}

export default function EditTrustPolicyPage() {
  const { role } = useParams<{ role: string }>();
  usePrincipalBreadcrumbs("role", role, { text: "Edit trust policy", href: `${roleHref(role)}/edit-trust-policy` });
  const { data, error } = useApi<{ trustPolicy: unknown }>(`/api/iam/roles/${role}`);
  if (!data) return <StatusIndicator type={error ? "error" : "loading"}>{error?.message ?? "Loading role"}</StatusIndicator>;
  return <TrustEditor role={role} initial={JSON.stringify(data.trustPolicy, null, 4)} />;
}
