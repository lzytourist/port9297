"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Button from "@cloudscape-design/components/button";
import Container from "@cloudscape-design/components/container";
import ContentLayout from "@cloudscape-design/components/content-layout";
import Form from "@cloudscape-design/components/form";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import CodeEditor from "@/components/CodeEditor";
import { eventsCrumbs, refreshEvents } from "@/components/events";
import { useInstance } from "@/components/InstanceProvider";
import { ActionErrorAlert, useAction, useBreadcrumbs, type ActionError } from "@/components/PageChrome";
import { Field, S3TagsEditor } from "@/components/s3";
import { api } from "@/lib/api";
import { busFormError, busHref, policyTemplate, type BusForm } from "@/lib/events";

export default function CreateEventBusPage() {
  useBreadcrumbs(eventsCrumbs({ text: "Event buses", href: "/events/buses" }, { text: "Create event bus", href: "/events/buses/create" }));
  const router = useRouter();
  const run = useAction();
  const { region } = useInstance();
  const [f, setF] = useState<BusForm>({ name: "", description: "", policy: "", tags: [] });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  const problem = busFormError(f, true);
  return (
    <ContentLayout header={<Header variant="h1">Create event bus</Header>}>
      <Form
        errorText={touched ? problem : undefined}
        actions={
          <SpaceBetween direction="horizontal" size="xs">
            <Button variant="link" onClick={() => router.push("/events/buses")}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={busy}
              onClick={async () => {
                setTouched(true);
                if (problem) return;
                setBusy(true);
                const done = await run(() => api("/api/events/buses", { method: "POST", body: JSON.stringify({ form: f }) }), `Event bus ${f.name} was created successfully.`, { successPath: "/events/bus", inlineError: true });
                setBusy(false);
                if (done.ok) {
                  await refreshEvents();
                  router.push(busHref(f.name));
                } else setError(done.error);
              }}
            >
              Create
            </Button>
          </SpaceBetween>
        }
      >
        <SpaceBetween size="l">
          <Container header={<Header variant="h2">Event bus detail</Header>}>
            <SpaceBetween size="l">
              <FormField label="Name" constraintText="Up to 256 characters: letters, numbers and / . - _ Can't start with aws.">
                <Input value={f.name} placeholder="Enter a name for the event bus" onChange={({ detail }) => setF({ ...f, name: detail.value })} />
              </FormField>
              <FormField label="Description - optional">
                <Textarea value={f.description} rows={2} onChange={({ detail }) => setF({ ...f, description: detail.value })} />
              </FormField>
            </SpaceBetween>
          </Container>
          <Container header={<Header variant="h2" description="Events are encrypted at rest.">Encryption</Header>}>
            <Field label="KMS key">Use AWS owned key</Field>
          </Container>
          <Container
            header={
              <Header variant="h2" description="Let other accounts or organizations put events on this bus." actions={<Button onClick={() => setF({ ...f, policy: policyTemplate(f.name, region) })}>Load template</Button>}>
                Resource-based policy - optional
              </Header>
            }
          >
            <CodeEditor ariaLabel="Resource-based policy" value={f.policy} onChange={(policy) => setF({ ...f, policy })} rows={12} />
          </Container>
          <Container header={<Header variant="h2">Tags - optional</Header>}>
            <S3TagsEditor tags={f.tags} onChange={(tags) => setF({ ...f, tags })} max={50} />
          </Container>
          <ActionErrorAlert error={error} />
        </SpaceBetween>
      </Form>
    </ContentLayout>
  );
}
