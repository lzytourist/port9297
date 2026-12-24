"use client";

import { useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Container from "@cloudscape-design/components/container";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Wizard from "@cloudscape-design/components/wizard";
import { WIZARD_STRINGS } from "@/components/iam";
import { PermissionsSummary, usePrincipalBreadcrumbs, refreshPrincipal } from "@/components/iam-pages";
import {
  NO_PERMISSIONS,
  permissionsBody,
  PermissionOptions,
  usePermissionsSummary,
  type PermissionChoices,
} from "@/components/iam-user";
import { useApi } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { userHref } from "@/lib/iam";

export default function AddPermissionsPage() {
  const { user } = useParams<{ user: string }>();
  const href = userHref(user);
  usePrincipalBreadcrumbs("user", user, { text: "Add permissions", href: `${href}/add-permissions` });
  const router = useRouter();
  const run = useAction();
  const { data } = useApi<{ groups: string[] }>(`/api/iam/users/${user}`);
  const [step, setStep] = useState(0);
  const [choices, setChoices] = useState<PermissionChoices>(NO_PERMISSIONS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const summary = usePermissionsSummary(choices);
  const nothing =
    (choices.option === "group" && choices.groups.length === 0) ||
    (choices.option === "copy" && choices.copyFrom.length === 0) ||
    (choices.option === "attach" && choices.policies.length === 0);

  return (
    <Wizard
      i18nStrings={{ ...WIZARD_STRINGS, submitButton: "Add permissions" }}
      activeStepIndex={step}
      isLoadingNextStep={busy}
      onCancel={() => router.push(href)}
      onNavigate={({ detail }) => {
        if (detail.requestedStepIndex > 0 && nothing) return;
        setStep(detail.requestedStepIndex);
      }}
      onSubmit={async () => {
        setBusy(true);
        const done = await run(
          () => api(`/api/iam/users/${user}/permissions`, { method: "POST", body: JSON.stringify(permissionsBody(choices)) }),
          "Permissions added to user.",
          { successPath: href, inlineError: true },
        );
        setBusy(false);
        if (done.ok) {
                  await refreshPrincipal("user", user);
                  router.push(href);
                }
        else setError(done.error);
      }}
      steps={[
        {
          title: `Add permissions to ${user}`,
          content: <PermissionOptions user={user} value={choices} onChange={setChoices} currentGroups={data?.groups} />,
        },
        {
          title: "Review",
          description: "The following policies will be attached to this user.",
          content: (
            <SpaceBetween size="l">
              <Container header={<Header variant="h2">Permissions summary</Header>}>
                <PermissionsSummary rows={summary} />
              </Container>
              <ActionErrorAlert error={error} />
            </SpaceBetween>
          ),
        },
      ]}
    />
  );
}
