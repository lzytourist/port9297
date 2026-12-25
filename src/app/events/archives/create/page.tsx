"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import Header from "@cloudscape-design/components/header";
import SpaceBetween from "@cloudscape-design/components/space-between";
import { ArchiveFields, eventsCrumbs, refreshEvents } from "@/components/events";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { api } from "@/lib/api";
import { archiveFormError, archiveHref, defaultArchiveForm } from "@/lib/events";

export default function CreateArchivePage() {
  return (
    <Suspense>
      <CreateArchive />
    </Suspense>
  );
}

function CreateArchive() {
  useBreadcrumbs(eventsCrumbs({ text: "Archives", href: "/events/archives" }, { text: "Create archive", href: "#" }));
  const router = useRouter();
  const run = useAction();
  const source = useSearchParams().get("source") ?? "";
  const [f, setF] = useState(() => defaultArchiveForm(source));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = archiveFormError(f, true);
  return (
    <ContentLayout header={<Header variant="h1">Create archive</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/events/archives")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api("/api/events/archives", { method: "POST", body: JSON.stringify({ form: f }) }), `Archive ${f.name} was created successfully.`, { successPath: "/events/archive", inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshEvents();
                  router.push(archiveHref(f.name));
                } else setError(done.error);
              }}
            >
              Create archive
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <ArchiveFields f={f} set={setF} creating />
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
