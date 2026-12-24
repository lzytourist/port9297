"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Alert from "@cloudscape-design/components/alert";
import Box from "@cloudscape-design/components/box";
import Button from "@cloudscape-design/components/button";
import ColumnLayout from "@cloudscape-design/components/column-layout";
import Container from "@cloudscape-design/components/container";
import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";
import FormField from "@cloudscape-design/components/form-field";
import Header from "@cloudscape-design/components/header";
import Input from "@cloudscape-design/components/input";
import Link from "@cloudscape-design/components/link";
import Modal from "@cloudscape-design/components/modal";
import SpaceBetween from "@cloudscape-design/components/space-between";
import Textarea from "@cloudscape-design/components/textarea";
import { invalidate } from "@/components/InstanceProvider";
import { refreshFunction } from "@/components/lambda";
import { ActionErrorAlert, useAction, type ActionError } from "@/components/PageChrome";
import { Field } from "@/components/s3";
import { api } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { functionHref, type FunctionConfig, type FunctionSettings } from "@/lib/lambda";

function ModalFooter(props: { onCancel: () => void; label: string; busy: boolean; disabled?: boolean; onConfirm: () => void }) {
  return (
    <Box float="right">
      <SpaceBetween direction="horizontal" size="xs">
        <Button variant="link" onClick={props.onCancel}>
          Cancel
        </Button>
        <Button variant="primary" loading={props.busy} disabled={props.disabled} onClick={props.onConfirm}>
          {props.label}
        </Button>
      </SpaceBetween>
    </Box>
  );
}

/** "Delete function": type "confirm", as the console asks. */
export function DeleteFunctionModal(props: { name: string; onDismiss: () => void; onDeleted: () => void }) {
  const run = useAction();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header="Delete function"
      onDismiss={props.onDismiss}
      footer={
        <ModalFooter
          onCancel={props.onDismiss}
          label="Delete"
          busy={busy}
          disabled={typed !== "confirm"}
          onConfirm={async () => {
            setBusy(true);
            const done = await run(
              () => api(`/api/lambda/functions/${props.name}`, { method: "DELETE" }),
              `Successfully deleted function "${props.name}".`,
              { successPath: "/lambda", inlineError: true },
            );
            setBusy(false);
            if (done.ok) {
              await invalidate("/api/lambda/functions");
              props.onDeleted();
            } else setError(done.error);
          }}
        />
      }
    >
      <SpaceBetween size="m">
        <Box>
          Deleting a function permanently removes the function code. The related logs and roles are retained in your
          account.
        </Box>
        <Alert type="warning">
          Triggers, permissions and other resources that point at <b>{props.name}</b> stop working when it&apos;s deleted.
        </Alert>
        <FormField label={<>To confirm deletion, type <i>confirm</i> in the field.</>}>
          <Input value={typed} placeholder="confirm" onChange={({ detail }) => setTyped(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** "Throttle": sets reserved concurrency to 0, so the function stops running. */
export function ThrottleModal(props: { name: string; onDismiss: () => void }) {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header="Throttle function"
      onDismiss={props.onDismiss}
      footer={
        <ModalFooter
          onCancel={props.onDismiss}
          label="Confirm"
          busy={busy}
          onConfirm={async () => {
            setBusy(true);
            const done = await run(
              () => api(`/api/lambda/functions/${props.name}/settings`, { method: "PUT", body: JSON.stringify({ setting: "reservedConcurrency", value: 0 }) }),
              `Successfully throttled function "${props.name}".`,
              { inlineError: true },
            );
            setBusy(false);
            if (done.ok) {
              await refreshFunction(props.name);
              props.onDismiss();
            } else setError(done.error);
          }}
        />
      }
    >
      <SpaceBetween size="m">
        <Box>
          Throttling sets the function&apos;s reserved concurrency to zero. All future invocations are throttled until you
          change the reserved concurrency on the Configuration tab, under Concurrency and recursion detection.
        </Box>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

/** "Publish new version": a snapshot of the current code and configuration. */
export function PublishVersionModal(props: { name: string; onDismiss: () => void }) {
  const run = useAction();
  const router = useRouter();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ActionError | null>(null);
  return (
    <Modal
      visible
      header={`Publish new version from ${props.name}`}
      onDismiss={props.onDismiss}
      footer={
        <ModalFooter
          onCancel={props.onDismiss}
          label="Publish"
          busy={busy}
          disabled={description.length > 256}
          onConfirm={async () => {
            setBusy(true);
            const done = await run(
              () => api<{ version: string }>(`/api/lambda/functions/${props.name}/versions`, { method: "POST", body: JSON.stringify({ description }) }),
              undefined,
              { inlineError: true },
            );
            setBusy(false);
            if (done.ok) {
              await refreshFunction(props.name);
              props.onDismiss();
              router.push(functionHref(props.name, "versions"));
            } else setError(done.error);
          }}
        />
      }
    >
      <SpaceBetween size="m">
        <Box>
          A version is a snapshot of your function&apos;s code and configuration. You can&apos;t change a version after you
          publish it.
        </Box>
        <FormField label={<>Version description - <i>optional</i></>} constraintText="Up to 256 characters">
          <Textarea value={description} placeholder="Enter a description" onChange={({ detail }) => setDescription(detail.value)} />
        </FormField>
        <ActionErrorAlert error={error} />
      </SpaceBetween>
    </Modal>
  );
}

const SOURCE_LABEL: Record<string, string> = { S3: "S3", SQS: "SQS", DynamoDB: "DynamoDB", Kinesis: "Kinesis", Other: "Other" };

function Node({ children }: { children: React.ReactNode }) {
  return <Container variant="stacked">{children}</Container>;
}

/** "Function overview": the diagram of triggers, layers and destinations, and the function's identifiers. */
export function FunctionOverview(props: { config: FunctionConfig; settings?: FunctionSettings; qualifier?: string }) {
  const router = useRouter();
  const { config, settings, qualifier } = props;
  const name = config.name;
  const destinations = settings?.async?.destinations ?? [];
  return (
    <Container header={<Header variant="h2">Function overview</Header>}>
      <ColumnLayout columns={2} variant="text-grid">
        <SpaceBetween size="m">
          <div style={{ display: "grid", gridTemplateColumns: "1fr auto 1fr", gap: 16, alignItems: "center" }}>
            <SpaceBetween size="xs">
              {(settings?.triggers ?? []).map((t) => (
                <Node key={t.id}>
                  <Box variant="small">{SOURCE_LABEL[t.source]}</Box>
                  <Box>{t.name}</Box>
                </Node>
              ))}
              {!qualifier && (
                <Button iconName="add-plus" onClick={() => router.push(`/lambda/functions/${name}/add-trigger`)}>
                  Add trigger
                </Button>
              )}
            </SpaceBetween>
            <Node>
              <SpaceBetween size="xxs">
                <Box variant="strong">{qualifier ? `${name}:${qualifier}` : name}</Box>
                <Link onFollow={(e) => { e.preventDefault(); router.push(functionHref(name, "code")); }}>
                  Layers ({config.layers.length})
                </Link>
              </SpaceBetween>
            </Node>
            <SpaceBetween size="xs">
              {destinations.map((d) => (
                <Node key={d.condition}>
                  <Box variant="small">{d.condition === "OnSuccess" ? "On success" : "On failure"}</Box>
                  <Box>{d.arn.split(":").pop()}</Box>
                </Node>
              ))}
              {!qualifier && (
                <Button iconName="add-plus" onClick={() => router.push(`/lambda/functions/${name}/add-destination`)}>
                  Add destination
                </Button>
              )}
            </SpaceBetween>
          </div>
        </SpaceBetween>
        <SpaceBetween size="l">
          <Field label="Description">{config.description || "-"}</Field>
          <Field label="Last modified">{formatDate(config.lastModified)}</Field>
          <Field label="Function ARN">
            <CopyToClipboard variant="inline" textToCopy={config.arn} copySuccessText="Function ARN copied" copyErrorText="Couldn't copy" />
          </Field>
          {!qualifier && (
            <Field label="Function URL">
              {settings?.url ? (
                <CopyToClipboard variant="inline" textToCopy={settings.url.url} copySuccessText="Function URL copied" copyErrorText="Couldn't copy" />
              ) : (
                "-"
              )}
            </Field>
          )}
        </SpaceBetween>
      </ColumnLayout>
    </Container>
  );
}
